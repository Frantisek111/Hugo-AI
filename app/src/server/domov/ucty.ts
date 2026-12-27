/** Účty Hugo domů. Všechny změny se zviditelní až po atomickém zápisu, včetně odpojení telefonu. */
import { createHash, randomBytes, randomInt, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  AKTIVACE_PLATNOST_H, PIN_DELKA, PIN_POKUSU, PIN_ZAMEK_MIN,
  type AktivaceRodice, type NovyUcetRodice, type PrihlaseniDomov, type UcetRodiceSestra,
} from '../../shared/domov.js';
import { ABECEDA_KODU, KOD_DELKA, kodRodice } from '../../shared/rodic.js';
import { Device } from '../../shared/schema.js';
import { stejneTajemstvi, zapisAtomicky } from '../events/soubory.js';
import { COST, hashovat, sedi } from '../ucty/hesla.js';

const hash = (t: string) => createHash('sha256').update(t).digest('hex');
const minuty = (m: number) => m * 60_000;
const iso = z.string().datetime({ offset: true });
const volitelnyHash = z.string().regex(/^[0-9a-f]{64}$/).nullable();
const procenta = z.number().int().min(0).max(100);

export const Nastaveni = z.object({
  hlasitost: procenta, jas: procenta, hlas: z.string().max(64), jazyk: z.enum(['cs', 'uk', 'en', 'sk']),
}).strict().partial();

const Ucet = z.object({
  id: z.string().uuid(), jmeno: z.string(), dite: z.string(), oddeleni: z.string().default(''), vytvoreno: iso,
  revize: z.string().uuid().default(() => randomUUID()),
  kodHash: volitelnyHash, kodVyprsi: iso.nullable(), pinHash: z.string().nullable(), tokenHash: volitelnyHash,
  chybyPin: z.number().int().nonnegative(), zamekDo: z.number().nonnegative(),
});
type Ucet = z.infer<typeof Ucet>;

const skore = z.number().int().min(0).max(5).nullable();
const Data = z.object({
  ucty: z.array(Ucet),
  zapujcky: z.record(Device.shape.id, z.object({
    // Den sjednaný při předání zachováme i po obnově na jiném počítači. Přístup končí podle do.
    ucet: z.string().uuid(), od: iso, do: iso, den: z.string().date().optional(), nastaveni: Nastaveni.default({}),
  })),
  schranky: z.record(z.string().uuid(), z.array(z.object({
    id: z.string().uuid(), typ: z.enum(['prosba', 'upozorneni', 'souhrn', 'strach', 'zapujcka']),
    cas: iso, nadpis: z.string(), text: z.string(), nalehave: z.boolean(), precteno: z.boolean(),
    strach: z.object({ pred: skore, po: skore }).optional(),
  }))),
  odeslano: z.array(z.string()),
  vraceno: z.record(Device.shape.id, z.number()).default({}),
});
export type DataDomova = z.infer<typeof Data>;

function nacist(soubor: string): DataDomova {
  let text: string;
  try {
    text = readFileSync(soubor, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return { ucty: [], zapujcky: {}, schranky: {}, odeslano: [], vraceno: {} };
    throw e;
  }
  try {
    const data = Data.parse(JSON.parse(text));
    const ucty = new Set(data.ucty.map((u) => u.id));
    const prideleno = Object.values(data.zapujcky).map((z) => z.ucet);
    if (ucty.size === data.ucty.length && new Set(prideleno).size === prideleno.length && prideleno.every((id) => ucty.has(id))) {
      return data;
    }
  } catch { /* do logu nepatří žádná část souboru */ }
  // Prázdný seznam by omylem zpřístupnil zapůjčená zařízení nemocnici.
  throw new Error('Soubor domov.json je poškozený. Obnovte ho ze zálohy.');
}

export class ChybaDomova extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export interface ZavislostiUctu {
  dataDir: string;
  verejnaUrl: () => string;
  now?: () => number;
  cost?: number;
}

const odpojeno = { pinHash: null, tokenHash: null, kodHash: null, kodVyprsi: null, chybyPin: 0, zamekDo: 0 };

export class UctyDomova {
  private readonly soubor: string;
  private readonly pokusy = new Map<string, number[]>();
  private readonly overovani = new Set<string>();
  private stav: DataDomova;

  constructor(private readonly d: ZavislostiUctu, private readonly zavrit: (id: string) => void) {
    this.soubor = path.join(d.dataDir, 'domov.json');
    this.stav = nacist(this.soubor);
  }

  get data(): Readonly<DataDomova> { return this.stav; }
  private get now() { return this.d.now?.() ?? Date.now(); }
  zmen(uprava: (data: DataDomova) => void): void {
    const nova = structuredClone(this.stav);
    uprava(nova);
    zapisAtomicky(this.soubor, JSON.stringify(nova));
    this.stav = nova;
  }

  ucet(id: string): Ucet {
    const u = this.stav.ucty.find((x) => x.id === id);
    if (!u) throw new ChybaDomova(404, 'Účet rodiče neexistuje.');
    return u;
  }

  private zmenUcet(id: string, zmena: Partial<Ucet>): void {
    this.ucet(id);
    this.zmen((data) => {
      const u = data.ucty.find((u) => u.id === id)!;
      Object.assign(u, zmena);
      if ('tokenHash' in zmena) u.revize = randomUUID();
    });
  }

  seznam(): UcetRodiceSestra[] {
    const zarizeni = new Map(Object.entries(this.stav.zapujcky).map(([zar, z]) => [z.ucet, zar]));
    return this.stav.ucty.map((u) => ({
      id: u.id, revize: u.revize, jmeno: u.jmeno, dite: u.dite, oddeleni: u.oddeleni, vytvoreno: u.vytvoreno,
      pripojen: Boolean(u.pinHash && u.tokenHash), zarizeni: zarizeni.get(u.id) ?? null,
      ...(u.zamekDo > this.now ? { zamceno_do: new Date(u.zamekDo).toISOString() } : {}),
      aktivace_do: u.kodHash && u.kodVyprsi && Date.parse(u.kodVyprsi) > this.now ? u.kodVyprsi : null,
    }));
  }

  vytvorit(n: NovyUcetRodice): UcetRodiceSestra {
    const id = randomUUID();
    const u = { ...n, id, revize: randomUUID(), vytvoreno: new Date(this.now).toISOString() };
    this.zmen((data) => data.ucty.push({ ...u, ...odpojeno }));
    return { ...u, pripojen: false, zarizeni: null, aktivace_do: null };
  }

  aktivace(id: string): AktivaceRodice {
    const url = this.d.verejnaUrl();
    if (!url) throw new ChybaDomova(503, 'Přístup pro rodiče není nastavený. Požádejte správce Centra.');
    let kod: string;
    do {
      kod = Array.from({ length: KOD_DELKA }, () => ABECEDA_KODU[randomInt(ABECEDA_KODU.length)]).join('');
    } while (this.stav.ucty.some((u) => u.kodHash === hash(kod)));
    const vyprsi = new Date(this.now + AKTIVACE_PLATNOST_H * 3_600_000).toISOString();
    this.zmenUcet(id, { ...odpojeno, kodHash: hash(kod), kodVyprsi: vyprsi });
    this.zavrit(id);
    return { kod, vyprsi, revize: this.ucet(id).revize, qr: { url, kod, typ: 'domov' } };
  }

  odhlasit(id: string): void {
    this.zmenUcet(id, odpojeno);
    this.zavrit(id);
  }

  smazat(id: string): void {
    this.ucet(id);
    if (Object.values(this.stav.zapujcky).some((z) => z.ucet === id)) {
      throw new ChybaDomova(409, 'Před smazáním účtu vraťte medvídka.');
    }
    this.zmen((data) => {
      data.ucty = data.ucty.filter((u) => u.id !== id);
      delete data.schranky[id];
    });
    this.zavrit(id);
  }

  private omezitIp(ip: string): void {
    const od = this.now - minuty(1);
    for (const [k, pokusy] of this.pokusy) if (pokusy[pokusy.length - 1] <= od) this.pokusy.delete(k);
    const casy = (this.pokusy.get(ip) ?? []).filter((t) => t > od);
    if (casy.length >= 5 || (!casy.length && this.pokusy.size >= 4096)) throw new ChybaDomova(429, 'Příliš mnoho pokusů. Zkuste to za minutu.');
    this.pokusy.set(ip, [...casy, this.now]);
  }

  private async overovat<T>(id: string, pin: string, akce: () => Promise<T>): Promise<T> {
    if (pin.length !== PIN_DELKA || !/^\d+$/.test(pin)) throw new ChybaDomova(400, 'PIN má šest číslic.');
    if (this.overovani.has(id)) throw new ChybaDomova(429, 'Ověřování ještě probíhá.');
    this.overovani.add(id);
    try { return await akce(); } finally { this.overovani.delete(id); }
  }

  async aktivovat(kod: string, pin: string, ip: string): Promise<PrihlaseniDomov> {
    this.omezitIp(ip);
    const zadany = kodRodice(kod);
    const otisk = zadany && hash(zadany);
    const platny = () => {
      const u = this.stav.ucty.find((x) => otisk && x.kodHash && stejneTajemstvi(x.kodHash, otisk));
      if (!u?.kodVyprsi || Date.parse(u.kodVyprsi) <= this.now) throw new ChybaDomova(404, 'Kód neplatí. Požádejte sestru o nový.');
      return u;
    };
    const { id } = platny();
    return this.overovat(id, pin, async () => {
      const pinHash = await hashovat(pin, this.d.cost ?? COST);
      const u = platny(); // během bcrypt mohl správce kód nahradit nebo zrušit
      if (u.id !== id) throw new ChybaDomova(404, 'Kód neplatí.');
      const token = randomBytes(32).toString('hex');
      this.zmenUcet(id, { ...odpojeno, pinHash, tokenHash: hash(token) });
      this.zavrit(id);
      return { token, ucet: { id, jmeno: u.jmeno, dite: u.dite } };
    });
  }

  overit(token?: string): string {
    const otisk = token && hash(token);
    const u = otisk && this.stav.ucty.find((x) => x.tokenHash && stejneTajemstvi(x.tokenHash, otisk));
    if (!u) throw new ChybaDomova(401, 'Telefon není aktivovaný. Naskenujte kód od sestry.');
    if (u.zamekDo > this.now) throw new ChybaDomova(429, 'Příliš mnoho špatných PINů. Zkuste to za ' + Math.ceil((u.zamekDo - this.now) / minuty(1)) + ' min.');
    return u.id;
  }

  async prihlasit(id: string, pin: string, token?: string): Promise<PrihlaseniDomov> {
    if (!token || this.overit(token) !== id) throw new ChybaDomova(401, 'Použijte aktivovaný telefon.');
    const u = this.ucet(id);
    if (!u.pinHash) throw new ChybaDomova(401, 'Telefon není aktivovaný.');
    const pinHash = u.pinHash;
    return this.overovat(id, pin, async () => {
      const ok = await sedi(pin, pinHash);
      this.overit(token);
      if (!ok) {
        const chyby = u.chybyPin + 1;
        if (chyby >= PIN_POKUSU) {
          this.zmenUcet(id, { chybyPin: 0, zamekDo: this.now + minuty(PIN_ZAMEK_MIN) });
          this.zavrit(id);
          throw new ChybaDomova(429, 'Příliš mnoho špatných PINů. Zkuste to za 15 min.');
        }
        this.zmenUcet(id, { chybyPin: chyby });
        throw new ChybaDomova(401, 'PIN nesedí. Zbývá pokusů: ' + (PIN_POKUSU - chyby) + '.');
      }
      if (u.chybyPin || u.zamekDo) this.zmenUcet(id, { chybyPin: 0, zamekDo: 0 });
      // Jde o odemčení téhož telefonu. Ztracená odpověď ho nesmí odhlásit.
      return { token, ucet: { id, jmeno: u.jmeno, dite: u.dite } };
    });
  }
}
