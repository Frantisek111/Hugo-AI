/**
 * HUGO DOMŮ (kontrakt shared/domov.ts): účty rodičů, aktivace telefonu (kód + PIN), zápůjčky medvídků domů
 * a schránka upozornění pro rodiče. Kód, PIN a token jen jako hash (data/domov.json).
 * Rodič dostane prosby, upozornění, souhrn a strach svého zapůjčeného medvídka, nikdy přepis ani citaci dítěte.
 */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import path from 'node:path';
import { ABECEDA_KODU, KOD_DELKA } from '../../shared/rodic.js';
import {
  AKTIVACE_PLATNOST_H, PIN_DELKA, PIN_POKUSU, PIN_ZAMEK_MIN,
  type AktivaceRodice, type DomovUdalost, type JaRodic, type NastaveniDomov, type NovyUcetRodice, type PolozkaDomov,
  type PrihlaseniDomov, type StavMedvidkaDomov, type UcetRodiceSestra, type Zapujcka, type ZmenaNastaveni,
} from '../../shared/domov.js';
import { jasNaProcenta, procentaNaJas } from '../../shared/jas.js';
import type { Device } from '../../shared/schema.js';
import type { SpojeniZarizeni, Upozorneni } from '../../shared/udalosti.js';
import { zkratit } from '../alerts/kratce.js';
import { nactiText, stejneTajemstvi, zapisAtomicky } from '../events/soubory.js';
import { hashovat, sedi } from '../ucty/hesla.js';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const MAX_POLOZEK = 100;
const AKTIVACE_ZA_MINUTU = 5;

interface Ucet {
  id: string;
  jmeno: string;
  dite: string;
  vytvoreno: string;
  kodHash: string | null;
  kodVyprsi: string | null;
  pinHash: string | null;
  tokenHash: string | null;
  chybyPin: number;
  zamekDo: number;
}
interface Data {
  ucty: Ucet[];
  /** idZarizeni → zápůjčka */
  zapujcky: Record<string, { ucet: string; od: string; do: string }>;
  /** idUctu → schránka (nejnovější první) */
  schranky: Record<string, PolozkaDomov[]>;
  /** id upozornění, která už šla rodiči (ať se neposílají znovu) */
  odeslano: string[];
}
type Posli = (u: DomovUdalost) => void;

export interface ZavislostiDomova {
  dataDir: string;
  getDevice: (id: string) => Device | undefined;
  upravZarizeni: (id: string, zmena: Partial<Device>) => unknown;
  spojeni: (id: string) => SpojeniZarizeni | undefined;
  najit: (id: string) => Promise<{ ok: boolean }>;
  upozorneni: () => Upozorneni[];
  /** medvídek je teď vydaný dítěti v nemocnici */
  vydany?: (id: string) => boolean;
  /** hlasy z nastavení nemocnice (výchozí + oddělení) */
  hlasy: () => { id: string; nazev: string }[];
  verejnaUrl: () => string;
  /** bcrypt cost (testy menší) */
  cost?: number;
  now?: () => number;
}

export class ChybaDomova extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

/** změna z aplikace rodiče → pole zařízení (zarizeni.yaml); config medvídkovi pak pošle spravce sám */
export function zmenaNaZarizeni(z: Partial<ZmenaNastaveni>): Partial<Device> {
  const out: Partial<Device> = {};
  if (z.hlasitost !== undefined) out.DEFAULT_VOLUME = Math.round(Math.max(0, Math.min(100, z.hlasitost)));
  if (z.jas !== undefined) out.LED_BRIGHTNESS = procentaNaJas(z.jas);
  if (z.jazyk !== undefined) out.jazyk = z.jazyk;
  if (z.hlas !== undefined) {
    if (z.hlas) Object.assign(out, { VOICE_ID: z.hlas, hlas_vlastni: true });
    else out.hlas_vlastni = false;
  }
  return out;
}

export class SluzbaDomova {
  private data: Data;
  private readonly soubor: string;
  private readonly odberatele = new Map<string, Set<Posli>>();
  private readonly pokusy = new Map<string, number[]>();
  private readonly mluvilo = new Map<string, boolean>();
  private readonly posledniRozhovor = new Map<string, string>();
  private readonly posledniStav = new Map<string, string>();

  constructor(private readonly d: ZavislostiDomova) {
    this.soubor = path.join(d.dataDir, 'domov.json');
    let nactena: Partial<Data> = {};
    try { nactena = JSON.parse(nactiText(this.soubor) || '{}') as Partial<Data>; } catch { /* prázdné */ }
    this.data = { ucty: nactena.ucty ?? [], zapujcky: nactena.zapujcky ?? {}, schranky: nactena.schranky ?? {}, odeslano: nactena.odeslano ?? [] };
  }

  private get now() { return this.d.now?.() ?? Date.now(); }
  private iso(ms = this.now) { return new Date(ms).toISOString(); }
  private ulozit() { zapisAtomicky(this.soubor, JSON.stringify(this.data)); }
  private ucet(id: string): Ucet {
    const u = this.data.ucty.find((x) => x.id === id);
    if (!u) throw new ChybaDomova(404, 'Účet rodiče neexistuje.');
    return u;
  }

  /* ------------------------------------------------------------ směrování (volá alerts/faze2 a start.ts) */

  /** medvídek je doma (zápůjčka platí) */
  jeDoma(zarizeni: string): boolean {
    const z = this.data.zapujcky[zarizeni];
    return Boolean(z && Date.parse(z.do) > this.now);
  }

  /** upozornění, které sestra nevidí: medvídek je doma a není naléhavé (naléhavé jde oběma) */
  skrytSestre(u: Pick<Upozorneni, 'zarizeni' | 'uroven'>): boolean {
    return this.jeDoma(u.zarizeni) && u.uroven !== 'nalehave';
  }

  /* ------------------------------------------------------------ sestra */

  seznam(): UcetRodiceSestra[] {
    return this.data.ucty.map((u) => ({
      id: u.id, jmeno: u.jmeno, dite: u.dite, vytvoreno: u.vytvoreno, pripojen: Boolean(u.tokenHash && u.pinHash),
      aktivace_do: u.kodHash && u.kodVyprsi && Date.parse(u.kodVyprsi) > this.now ? u.kodVyprsi : null,
      zarizeni: Object.entries(this.data.zapujcky).find(([, z]) => z.ucet === u.id)?.[0] ?? null,
    }));
  }

  vytvorit(n: NovyUcetRodice): UcetRodiceSestra {
    const u: Ucet = {
      id: randomUUID(), jmeno: n.jmeno.trim(), dite: n.dite.trim(), vytvoreno: this.iso(),
      kodHash: null, kodVyprsi: null, pinHash: null, tokenHash: null, chybyPin: 0, zamekDo: 0,
    };
    this.data.ucty.push(u);
    this.ulozit();
    return this.seznam().find((x) => x.id === u.id)!;
  }

  /** nový jednorázový kód (72 h); starý tím neplatí */
  aktivace(id: string): AktivaceRodice {
    const u = this.ucet(id);
    let kod = '';
    for (let i = 0; i < KOD_DELKA; i++) kod += ABECEDA_KODU[randomInt(ABECEDA_KODU.length)];
    u.kodHash = hash(kod);
    u.kodVyprsi = this.iso(this.now + AKTIVACE_PLATNOST_H * 3_600_000);
    this.ulozit();
    return { kod, vyprsi: u.kodVyprsi, qr: { url: this.d.verejnaUrl(), kod, typ: 'domov' } };
  }

  /** telefon musí znovu aktivovat (kódem od sestry) */
  odhlasit(id: string): void {
    const u = this.ucet(id);
    u.tokenHash = null;
    u.pinHash = null;
    this.ulozit();
    this.zavrit(id);
  }

  smazat(id: string): void {
    this.ucet(id);
    for (const [zar, z] of Object.entries(this.data.zapujcky)) if (z.ucet === id) delete this.data.zapujcky[zar];
    this.data.ucty = this.data.ucty.filter((u) => u.id !== id);
    delete this.data.schranky[id];
    this.ulozit();
    this.zavrit(id);
  }

  zapujcky(): Record<string, Zapujcka> {
    const out: Record<string, Zapujcka> = {};
    for (const [zar, z] of Object.entries(this.data.zapujcky)) {
      const u = this.data.ucty.find((x) => x.id === z.ucet);
      if (u) out[zar] = { ucet: u.id, jmeno: u.jmeno, dite: u.dite, od: z.od, do: z.do };
    }
    return out;
  }

  pujcit(zarizeni: string, ucetId: string, doKdy: string): Zapujcka {
    const u = this.ucet(ucetId);
    if (!this.d.getDevice(zarizeni)) throw new ChybaDomova(404, 'Medvídek neexistuje.');
    if (this.d.vydany?.(zarizeni)) throw new ChybaDomova(409, 'Medvídek je teď u dítěte v nemocnici. Nejdřív ho vraťte.');
    const konec = new Date(doKdy);
    if (Number.isNaN(konec.getTime())) throw new ChybaDomova(400, 'Neplatné datum.');
    konec.setHours(23, 59, 59, 0);
    if (konec.getTime() <= this.now) throw new ChybaDomova(400, 'Datum musí být v budoucnosti.');
    // jeden rodič = jeden medvídek: předchozí zápůjčka tohoto účtu končí
    for (const [zar, z] of Object.entries(this.data.zapujcky)) if (z.ucet === ucetId && zar !== zarizeni) delete this.data.zapujcky[zar];
    this.data.zapujcky[zarizeni] = { ucet: u.id, od: this.iso(), do: konec.toISOString() };
    // co bylo před zápůjčkou, rodič nedostane
    for (const a of this.d.upozorneni()) if (a.zarizeni === zarizeni && !this.data.odeslano.includes(a.id)) this.data.odeslano.push(a.id);
    this.data.odeslano = this.data.odeslano.slice(-2000);
    this.vlozit(u.id, { typ: 'zapujcka', nadpis: 'Hugo je doma', text: `Hugo je u vás do ${datum(konec.toISOString())}.`, nalehave: false });
    this.ulozit();
    this.vyslatStav(u.id, true);
    return this.zapujcky()[zarizeni];
  }

  ukoncit(zarizeni: string): string | null {
    const z = this.data.zapujcky[zarizeni];
    if (!z) return null;
    delete this.data.zapujcky[zarizeni];
    this.vlozit(z.ucet, { typ: 'zapujcka', nadpis: 'Zápůjčka skončila', text: 'Hugo se vrátil do nemocnice. Děkujeme!', nalehave: false });
    this.ulozit();
    this.vyslatStav(z.ucet, true);
    return z.ucet;
  }

  /* ------------------------------------------------------------ rodič: přihlášení */

  private omezitIp(ip: string): void {
    const casy = (this.pokusy.get(ip) ?? []).filter((t) => this.now - t < 60_000);
    if (casy.length >= AKTIVACE_ZA_MINUTU) throw new ChybaDomova(429, 'Příliš mnoho pokusů. Zkuste to za minutu.');
    casy.push(this.now);
    this.pokusy.set(ip, casy);
  }

  private overitTvarPinu(pin: unknown): string {
    const p = String(pin ?? '');
    if (!new RegExp(`^\\d{${PIN_DELKA}}$`).test(p)) throw new ChybaDomova(400, `PIN má ${PIN_DELKA} číslic.`);
    return p;
  }

  private async novyToken(u: Ucet): Promise<PrihlaseniDomov> {
    const token = randomBytes(32).toString('hex');
    u.tokenHash = hash(token);
    this.ulozit();
    return { token, ucet: { id: u.id, jmeno: u.jmeno, dite: u.dite } };
  }

  async aktivovat(kodZadany: string, pin: unknown, ip: string): Promise<PrihlaseniDomov> {
    this.omezitIp(ip);
    const p = this.overitTvarPinu(pin);
    const h = hash(String(kodZadany ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
    const u = this.data.ucty.find((x) => x.kodHash && stejneTajemstvi(x.kodHash, h) && x.kodVyprsi && Date.parse(x.kodVyprsi) > this.now);
    if (!u) throw new ChybaDomova(404, 'Kód neplatí. Požádejte sestru o nový.');
    u.kodHash = null; // jednorázový
    u.kodVyprsi = null;
    u.pinHash = await hashovat(p, this.d.cost ?? 10);
    u.chybyPin = 0;
    u.zamekDo = 0;
    this.zavrit(u.id); // starý telefon ven
    return this.novyToken(u);
  }

  /** stejný telefon: účet + PIN → nový token. 5 špatných = zámek 15 min. */
  async prihlasit(ucetId: string, pin: unknown): Promise<PrihlaseniDomov> {
    const u = this.data.ucty.find((x) => x.id === ucetId);
    if (!u || !u.pinHash) throw new ChybaDomova(401, 'Telefon není aktivovaný. Naskenujte kód od sestry.');
    if (u.zamekDo > this.now) {
      const min = Math.ceil((u.zamekDo - this.now) / 60_000);
      throw new ChybaDomova(429, `Příliš mnoho špatných PINů. Zkuste to za ${min} min.`);
    }
    const p = this.overitTvarPinu(pin);
    if (!(await sedi(p, u.pinHash))) {
      u.chybyPin += 1;
      if (u.chybyPin >= PIN_POKUSU) {
        u.chybyPin = 0;
        u.zamekDo = this.now + PIN_ZAMEK_MIN * 60_000;
        this.ulozit();
        throw new ChybaDomova(429, `Příliš mnoho špatných PINů. Zkuste to za ${PIN_ZAMEK_MIN} min.`);
      }
      this.ulozit();
      throw new ChybaDomova(401, `PIN nesedí. Zbývá pokusů: ${PIN_POKUSU - u.chybyPin}.`);
    }
    u.chybyPin = 0;
    return this.novyToken(u);
  }

  /** id účtu podle tokenu, jinak 401 */
  overit(token: string | undefined): string {
    if (!token) throw new ChybaDomova(401, 'Přihlaste se PINem.');
    const h = hash(token);
    const u = this.data.ucty.find((x) => x.tokenHash && stejneTajemstvi(x.tokenHash, h));
    if (!u) throw new ChybaDomova(401, 'Přihlaste se PINem.');
    return u.id;
  }

  /** jen ověří, jestli token patří účtu domov (WS rozhodne, kam spojení patří) */
  jeToken(token: string): boolean {
    try { this.overit(token); return true; } catch { return false; }
  }

  /* ------------------------------------------------------------ rodič: data */

  ja(id: string): JaRodic {
    const u = this.ucet(id);
    return { id: u.id, jmeno: u.jmeno, dite: u.dite, neprectene: (this.data.schranky[id] ?? []).filter((p) => !p.precteno).length };
  }

  private zarizeniUctu(id: string): string | null {
    const e = Object.entries(this.data.zapujcky).find(([zar, z]) => z.ucet === id && this.jeDoma(zar));
    return e?.[0] ?? null;
  }

  private nutneZarizeni(id: string): string {
    const z = this.zarizeniUctu(id);
    if (!z) throw new ChybaDomova(409, 'Hugo teď u vás není zapůjčený.');
    return z;
  }

  medvidek(id: string): StavMedvidkaDomov | null {
    const zar = this.zarizeniUctu(id);
    if (!zar) return null;
    const z = this.data.zapujcky[zar];
    const d = this.d.getDevice(zar);
    const s = this.d.spojeni(zar);
    return {
      zapujcka: { od: z.od, do: z.do }, nazev: d?.nazev || 'Hugo', online: Boolean(s?.pripojeno), baterie: null,
      mluvi: Boolean(s?.v_rozhovoru), posledni_rozhovor: this.posledniRozhovor.get(zar) ?? s?.posledni_kontakt ?? null,
    };
  }

  nastaveni(id: string): NastaveniDomov {
    const zar = this.nutneZarizeni(id);
    const d = this.d.getDevice(zar);
    if (!d) throw new ChybaDomova(404, 'Medvídek neexistuje.');
    const jazyk = (['cs', 'uk', 'en', 'sk'] as const).find((j) => j === d.jazyk) ?? 'cs';
    return {
      hlasitost: d.DEFAULT_VOLUME, jas: jasNaProcenta(d.LED_BRIGHTNESS), hlas: d.hlas_vlastni ? d.VOICE_ID : '', jazyk,
      hlasy: this.d.hlasy(), online: Boolean(this.d.spojeni(zar)?.pripojeno),
    };
  }

  zmenitNastaveni(id: string, z: Partial<ZmenaNastaveni>): NastaveniDomov {
    const zar = this.nutneZarizeni(id);
    if (z.hlas && !this.d.hlasy().some((h) => h.id === z.hlas)) throw new ChybaDomova(400, 'Tenhle hlas není v nabídce.');
    this.d.upravZarizeni(zar, zmenaNaZarizeni(z));
    return this.nastaveni(id);
  }

  async najit(id: string): Promise<{ ok: boolean; online: boolean }> {
    const zar = this.nutneZarizeni(id);
    const online = Boolean(this.d.spojeni(zar)?.pripojeno);
    if (!online) return { ok: false, online };
    return { ok: (await this.d.najit(zar)).ok, online };
  }

  schranka(id: string): PolozkaDomov[] {
    this.ucet(id);
    return this.data.schranky[id] ?? [];
  }

  precteno(id: string, polozka?: string): void {
    for (const p of this.data.schranky[id] ?? []) if (!polozka || p.id === polozka) p.precteno = true;
    this.ulozit();
  }

  /* ------------------------------------------------------------ živě */

  odebirat(id: string, posli: Posli): () => void {
    const s = this.odberatele.get(id) ?? new Set();
    s.add(posli);
    this.odberatele.set(id, s);
    posli({ typ: 'stav', medvidek: this.medvidek(id) });
    return () => { s.delete(posli); if (!s.size) this.odberatele.delete(id); };
  }

  private zavrit(id: string): void {
    this.odberatele.delete(id);
  }

  private vyslat(id: string, u: DomovUdalost): void {
    for (const posli of this.odberatele.get(id) ?? []) {
      try { posli(u); } catch { /* jeden telefon nesmí shodit ostatní */ }
    }
  }

  private vyslatStav(id: string, vzdy = false): void {
    const m = this.medvidek(id);
    const klic = JSON.stringify(m ? { ...m, posledni_rozhovor: m.posledni_rozhovor?.slice(0, 16) } : null);
    if (!vzdy && this.posledniStav.get(id) === klic) return;
    this.posledniStav.set(id, klic);
    this.vyslat(id, { typ: 'stav', medvidek: m });
  }

  private vlozit(ucet: string, p: Omit<PolozkaDomov, 'id' | 'cas' | 'precteno'>): PolozkaDomov {
    const polozka: PolozkaDomov = { id: randomUUID(), cas: this.iso(), precteno: false, ...p };
    this.data.schranky[ucet] = [polozka, ...(this.data.schranky[ucet] ?? [])].slice(0, MAX_POLOZEK);
    return polozka;
  }

  private doSchranky(zarizeni: string, typ: 'upozorneni' | 'souhrn' | 'strach', p: Omit<PolozkaDomov, 'id' | 'cas' | 'precteno' | 'typ'>): void {
    const z = this.data.zapujcky[zarizeni];
    if (!z || !this.jeDoma(zarizeni)) return;
    const polozka = this.vlozit(z.ucet, { typ: typ === 'upozorneni' && !p.nalehave && p.nadpis === 'Dítě prosí' ? 'prosba' : typ, ...p });
    this.ulozit();
    this.vyslat(z.ucet, { typ, polozka });
  }

  /** souhrn od medvídka (PROTOCOL 7c) */
  souhrn(zarizeni: string, text: string, pred?: number, po?: number): void {
    if (!this.jeDoma(zarizeni)) return;
    this.doSchranky(zarizeni, 'souhrn', { nadpis: 'Souhrn dne', text: zkratit(text.replace(/\s+/g, ' ').trim()), nalehave: false, ...(pred !== undefined || po !== undefined ? { strach: { pred: pred ?? null, po: po ?? null } } : {}) });
  }

  /** strach na prstech (PROTOCOL 7b); „před“ si zapamatuje, při „po“ pošle před → po */
  private strachPred = new Map<string, number>();
  strach(zarizeni: string, hodnota: number, kdy: 'pred' | 'po' | 'behem'): void {
    if (!this.jeDoma(zarizeni)) return;
    if (kdy === 'pred') { this.strachPred.set(zarizeni, hodnota); return; }
    if (kdy !== 'po') return;
    const pred = this.strachPred.get(zarizeni) ?? null;
    this.doSchranky(zarizeni, 'strach', {
      nadpis: 'Strach na prstech', text: pred !== null ? `Před ${pred} z 5, teď ${hodnota} z 5.` : `Teď ${hodnota} z 5.`,
      nalehave: false, strach: { pred, po: hodnota },
    });
  }

  /** po každé změně: nová upozornění zapůjčených medvídků → rodičům, změna stavu medvídka → WS */
  soulad(): void {
    let zmena = false;
    for (const a of this.d.upozorneni()) {
      if (this.data.odeslano.includes(a.id) || !this.jeDoma(a.zarizeni)) continue;
      this.data.odeslano.push(a.id);
      zmena = true;
      const nalehave = a.uroven === 'nalehave';
      // bez citace dítěte: jen krátký popis / vzkaz
      const text = zkratit((a.kratce || a.vzkaz || a.popis || '').trim()) || (a.prosba ? 'Dítě o něco prosí.' : 'Hugo něco zaznamenal.');
      this.doSchranky(a.zarizeni, 'upozorneni', { nadpis: nalehave ? 'Naléhavé' : a.prosba ? 'Dítě prosí' : 'Upozornění', text, nalehave });
    }
    if (zmena) { this.data.odeslano = this.data.odeslano.slice(-2000); this.ulozit(); }
    for (const [zar, z] of Object.entries(this.data.zapujcky)) {
      const mluvi = Boolean(this.d.spojeni(zar)?.v_rozhovoru);
      if (this.mluvilo.get(zar) && !mluvi) this.posledniRozhovor.set(zar, this.iso());
      this.mluvilo.set(zar, mluvi);
      if (this.odberatele.has(z.ucet)) this.vyslatStav(z.ucet);
    }
  }
}

const datum = (iso: string) => {
  const d = new Date(iso);
  return `${d.getDate()}. ${d.getMonth() + 1}.`;
};
