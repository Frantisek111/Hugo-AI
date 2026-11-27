/**
 * Přepisy: data/udalosti/YYYY-MM-DD/<id>.jsonl (den = místní den vzniku události).
 * Řádek je buď UlozenaUdalost, nebo dodatečné označení repliky dítěte úrovní upozornění:
 *   {"typ":"oznaceni","replika_id":"<boot>-<seq>","uroven":"nalehave"}
 * Soubor se jen doplňuje; nacti() označení sloučí do pole `uroven` repliky (platí nejvyšší).
 * Čtěte proto přepisy přes nacti(), ne přímo ze souboru. Přepisuje ho jen retence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { vyssiUroven, type Uroven, type UlozenaUdalost } from '../../shared/udalosti.js';
import { normalizujText } from '../ai/klasifikator.js';
import { denZ, JE_DEN, jakoRadky, nactiRadky, pridejRadek, vypisSlozku, zapisAtomicky } from './soubory.js';

interface Oznaceni { typ: 'oznaceni'; replika_id: string; uroven: Uroven }
type Radek = UlozenaUdalost | Oznaceni;

const jeRadek = (r: unknown): r is Radek => {
  const z = r as Partial<UlozenaUdalost> & Partial<Oznaceni> | null;
  return !!z && typeof z.typ === 'string' && (z.typ === 'oznaceni' ? typeof z.replika_id === 'string' : typeof z.id === 'string' && typeof z.cas === 'string');
};
const radkySouboru = (soubor: string) => nactiRadky(soubor).filter(jeRadek);

function slozit(radky: Radek[]): UlozenaUdalost[] {
  const udalosti = new Map<string, UlozenaUdalost>();
  const oznaceni: Oznaceni[] = [];
  for (const r of radky) {
    if (r.typ === 'oznaceni') oznaceni.push(r);
    else udalosti.set(r.id, r);
  }
  for (const o of oznaceni) {
    const u = udalosti.get(o.replika_id);
    if (u) u.uroven = u.uroven ? vyssiUroven(u.uroven, o.uroven) : o.uroven;
  }
  return [...udalosti.values()];
}

export class Prepisy {
  constructor(private readonly koren: string) {}

  /** id zařízení musí být už ověřené (existující zařízení) */
  private soubor(den: string, zarizeni: string): string {
    return path.join(this.koren, den, `${path.basename(zarizeni)}.jsonl`);
  }

  private soubory(zarizeni: string): string[] {
    return vypisSlozku(this.koren).filter((d) => JE_DEN.test(d)).map((d) => this.soubor(d, zarizeni)).filter((s) => fs.existsSync(s));
  }

  pridat(u: UlozenaUdalost): void {
    pridejRadek(this.soubor(denZ(u.cas), u.zarizeni), u);
  }

  /** všechny uložené události zařízení, čas vzestupně */
  nacti(zarizeni: string): UlozenaUdalost[] {
    return slozit(this.soubory(zarizeni).flatMap(radkySouboru))
      .sort((a, b) => a.cas.localeCompare(b.cas) || a.boot - b.boot || a.seq - b.seq);
  }

  oznacit(zarizeni: string, replikaId: string, uroven: Uroven): void {
    for (const soubor of this.soubory(zarizeni)) {
      const replika = slozit(radkySouboru(soubor)).find((u) => u.id === replikaId);
      if (!replika) continue;
      if (!replika.uroven || vyssiUroven(replika.uroven, uroven) !== replika.uroven) {
        pridejRadek(soubor, { typ: 'oznaceni', replika_id: replikaId, uroven } satisfies Oznaceni);
      }
      return;
    }
  }

  /** nejnovější replika dítěte se stejnou větou v okně ± oknoMs */
  najdiRepliku(zarizeni: string, veta: string, kdy: number, oknoMs: number): string | undefined {
    const hledana = normalizujText(veta);
    if (!hledana) return undefined;
    return this.nacti(zarizeni).reverse().find((u) =>
      u.typ === 'replika' && u.kdo === 'dite' && Math.abs(Date.parse(u.cas) - kdy) <= oknoMs && normalizujText(u.text) === hledana)?.id;
  }

  smazatZarizeni(zarizeni: string): void {
    for (const soubor of this.soubory(zarizeni)) fs.rmSync(soubor, { force: true });
    this.uklidPrazdneDny();
  }

  /** smaže události starší než hranice (ms) u všech zařízení */
  smazatStarsi(hranice: number): void {
    for (const den of vypisSlozku(this.koren).filter((d) => JE_DEN.test(d))) {
      for (const nazev of vypisSlozku(path.join(this.koren, den))) {
        const soubor = path.join(this.koren, den, nazev);
        // zbytky po nedokončeném přepisu mohou obsahovat text, pryč s nimi
        if (!nazev.endsWith('.jsonl')) { fs.rmSync(soubor, { force: true, recursive: true }); continue; }
        const radky = radkySouboru(soubor);
        const zustanou = radky.filter((r) => r.typ !== 'oznaceni' && Date.parse(r.cas) >= hranice) as UlozenaUdalost[];
        const ids = new Set(zustanou.map((u) => u.id));
        const nove = radky.filter((r) => (r.typ === 'oznaceni' ? ids.has(r.replika_id) : ids.has(r.id)));
        if (!nove.length) fs.rmSync(soubor, { force: true });
        else if (nove.length !== radky.length) zapisAtomicky(soubor, jakoRadky(nove));
      }
    }
    this.uklidPrazdneDny();
  }

  private uklidPrazdneDny(): void {
    for (const den of vypisSlozku(this.koren).filter((d) => JE_DEN.test(d))) {
      const slozka = path.join(this.koren, den);
      if (!vypisSlozku(slozka).length) fs.rmdirSync(slozka);
    }
  }
}
