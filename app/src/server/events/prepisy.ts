/**
 * Přepisy: data/udalosti/YYYY-MM-DD/<id>.jsonl (den = místní den vzniku události).
 * Řádek je buď UlozenaUdalost, nebo dodatečné označení repliky dítěte úrovní upozornění:
 *   {"typ":"oznaceni","replika_id":"<boot>-<seq>","uroven":"nalehave","predani":3}
 * Soubor se jen doplňuje; nacti() označení sloučí do pole `uroven` repliky (platí nejvyšší).
 * Čtěte proto přepisy přes nacti(), ne přímo ze souboru. Přepisuje ho jen retence.
 */
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { EvChyba, vyssiUroven, type Uroven, type UlozenaUdalost } from '../../shared/udalosti.js';
import { klicVety } from '../alerts/engine.js';
import { verejnaChyba } from '../link/diagnostika.js';
import { denZ, JE_DEN, jakoRadky, nactiRadky, pridejRadek, vypisSlozku, zapisAtomicky } from './soubory.js';
import type { Zive } from './zive.js';

interface Oznaceni { typ: 'oznaceni'; replika_id: string; uroven: Uroven }
// Jen na disku. Pořadí předání nemůže nastavit medvídek a nesmí se vrátit v API.
type Radek = (UlozenaUdalost | Oznaceni) & { predani?: number };

const jeRadek = (r: unknown): r is Radek => {
  const z = r as Partial<UlozenaUdalost> & Partial<Oznaceni> | null;
  return !!z && typeof z.typ === 'string' && (z.typ === 'oznaceni' ? typeof z.replika_id === 'string' : typeof z.id === 'string' && typeof z.cas === 'string');
};
const radkySouboru = (soubor: string) => nactiRadky(soubor).filter(jeRadek);

// Starší záznamy mohou mít kromě zprávy i další diagnostická pole. Při čtení
// a zápisu chyby propustíme pouze ověřené údaje události a veřejný popis.
const cas = z.string().datetime({ offset: true });
const ChybaVPrepisu = EvChyba.extend({
  id: z.string(), zarizeni: z.string(), cas, prijato: cas,
}).strip().refine((u) => u.id === `${u.boot}-${u.seq}`);

function slozit(zarizeni: string, radky: Radek[]): UlozenaUdalost[] {
  const udalosti = new Map<string, UlozenaUdalost>();
  const oznaceni: Oznaceni[] = [];
  for (const r of radky) {
    if (r.typ === 'oznaceni') oznaceni.push(r);
    else if (r.typ === 'chyba') {
      const chyba = ChybaVPrepisu.safeParse({ ...r, ...verejnaChyba(r.faze) });
      if (chyba.success && chyba.data.zarizeni === zarizeni) udalosti.set(r.id, chyba.data);
    } else {
      const { predani: _, ...udalost } = r;
      udalosti.set(r.id, udalost);
    }
  }
  for (const o of oznaceni) {
    const u = udalosti.get(o.replika_id);
    if (u && u.typ !== 'chyba') u.uroven = u.uroven ? vyssiUroven(u.uroven, o.uroven) : o.uroven;
  }
  return [...udalosti.values()];
}

export class Prepisy {
  constructor(private readonly koren: string, private readonly zive: Pick<Zive, 'seq' | 'casNovehoDitete'>) {}

  /** Předání se uloží před mazáním. Ani po chybě mazání a restartu nesmí přežít stará věta či její označení. */
  private aktualni(zarizeni: string, radky: Radek[]): Radek[] {
    const predani = this.zive.seq(zarizeni);
    const od = this.zive.casNovehoDitete(zarizeni);
    const puvodni = new Set<string>();
    return radky.filter((r) => {
      if (r.predani !== undefined) return r.predani === predani;
      // Starý formát nemá pořadí. Hranice je v celých sekundách, v téže sekundě
      // proto nelze spolehlivě přiřadit ani řádek s přesným časem přijetí.
      if (r.typ === 'oznaceni') return puvodni.has(r.replika_id);
      if (predani && !(typeof r.prijato === 'string' && Date.parse(r.prijato) >= od + 1000 && Date.parse(r.cas) >= od + 1000)) return false;
      puvodni.add(r.id);
      return true;
    });
  }

  /** id zařízení musí být už ověřené (existující zařízení) */
  private soubor(den: string, zarizeni: string): string {
    return path.join(this.koren, den, `${path.basename(zarizeni)}.jsonl`);
  }

  private soubory(zarizeni: string): string[] {
    return vypisSlozku(this.koren).filter((d) => JE_DEN.test(d)).map((d) => this.soubor(d, zarizeni)).filter((s) => fs.existsSync(s));
  }

  pridat(u: UlozenaUdalost): void {
    const radek = u.typ === 'chyba' ? ChybaVPrepisu.parse({ ...u, ...verejnaChyba(u.faze) }) : u;
    pridejRadek(this.soubor(denZ(u.cas), u.zarizeni), { ...radek, predani: this.zive.seq(u.zarizeni) });
  }

  /** události od posledního předání zařízení, čas vzestupně */
  nacti(zarizeni: string): UlozenaUdalost[] {
    return slozit(zarizeni, this.soubory(zarizeni).flatMap((soubor) => this.aktualni(zarizeni, radkySouboru(soubor))))
      .sort((a, b) => a.cas.localeCompare(b.cas) || a.boot - b.boot || a.seq - b.seq);
  }

  oznacit(zarizeni: string, replikaId: string, uroven: Uroven): void {
    for (const soubor of this.soubory(zarizeni)) {
      const replika = slozit(zarizeni, this.aktualni(zarizeni, radkySouboru(soubor))).find((u) => u.id === replikaId);
      if (!replika) continue;
      if (!replika.uroven || vyssiUroven(replika.uroven, uroven) !== replika.uroven) {
        pridejRadek(soubor, { typ: 'oznaceni', replika_id: replikaId, uroven, predani: this.zive.seq(zarizeni) } satisfies Radek);
      }
      return;
    }
  }

  /** nejnovější replika dítěte se stejnou větou v okně ± oknoMs */
  najdiRepliku(zarizeni: string, veta: string, kdy: number, oknoMs: number): string | undefined {
    const hledana = klicVety(veta);
    if (!hledana) return undefined;
    return this.nacti(zarizeni).reverse().find((u) =>
      u.typ === 'replika' && u.kdo === 'dite' && Math.abs(Date.parse(u.cas) - kdy) <= oknoMs && klicVety(u.text) === hledana)?.id;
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
        const aktualni = this.aktualni(path.basename(nazev, '.jsonl'), radky);
        const ids = new Set(aktualni.flatMap((r) => r.typ !== 'oznaceni' && Date.parse(r.cas) >= hranice ? [r.id] : []));
        const nove = aktualni.filter((r) => r.typ === 'oznaceni' ? ids.has(r.replika_id) : Date.parse(r.cas) >= hranice);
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
