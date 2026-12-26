/**
 * FÁZE 10: „Hugo se učí z minulých rozhovorů“ (kontrakt shared/uceni.ts). Zachytí rozhovor při Vrátit / souhrnu po hotovo
 * (dřív, než se přepis smaže), na pozadí ho vyhodnotí, z hodnocení skládá lekce a medvídkům posílá jen schválenou verzi
 * (config lekce po každém připojení a po schválení).
 */
import { createHash, randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { LEKCE_MAX, MAX_ODRAZEK, type Lekce, type StavUceni, UlozeneHodnoceni, type VerzeLekci } from '../../shared/uceni.js';
import type { SpojeniZarizeni, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { nactiRadky, nactiText, pridejRadek, zapisAtomicky } from '../events/soubory.js';
import { sendApiError } from '../routes/stav.js';
import { demoPovoleno } from '../podminky.js';
import { readSecrets } from '../secrets.js';
import { StorageError, validBody } from '../storage/index.js';
import { requireSpravce, requireUzivatel, zaznamenatCinnost } from '../ucty/pristup.js';
import { vycistit, vyhodnotit, type Podklad } from './hodnoceni.js';
import { platnaVerze, spocitatLekce, textSablonou } from './lekce.js';

export interface ZavislostiUceni {
  dataDir: string;
  aktivni: (zarizeni: string) => Navsteva | undefined;
  aktivniVsechny: () => Record<string, Navsteva>;
  prepis: (zarizeni: string) => readonly UlozenaUdalost[];
  upozorneni: () => Upozorneni[];
  idZarizeni: () => string[];
  spojeni: (zarizeni: string) => SpojeniZarizeni | undefined;
  posliConfig: (zarizeni: string, zmeny: { lekce: string }) => boolean;
  apiKey: () => string;
  /** Kompatibilita se starším startem. Hodnocení už do profilu nezapisujeme. */
  doPameti?: (z: { patient: string; vysetreni: string; text: string; oddeleni?: string }) => Promise<void>;
}

const StavSouboru = z.object({
  // Zachovat požadavek na odstranění i po přepsání neplatného souboru změnou přepínače.
  vynechano: z.literal(true).optional(),
  vypnute: z.array(z.string().regex(/^[a-f0-9]{12}$/)),
  verze: z.array(z.object({
    cislo: z.number().int().positive(), cas: z.string().datetime(), kdo: z.string(), text: z.string().max(LEKCE_MAX),
    odvolano: z.literal(true).optional(),
  }).strict()),
}).strict();
type StavSouboru = z.infer<typeof StavSouboru>;

// Pro opakované zachycení stejné návštěvy stačí otisk jejího náhodného id.
const otisk = (id: string) => createHash('sha256').update(id).digest('hex');

export class Uceni {
  private readonly hodnoceni: UlozeneHodnoceni[] = [];
  private stav: StavSouboru = { vypnute: [], verze: [] };
  private lekce: Lekce[] = [];
  private revize = randomUUID();
  private vynechano = false;
  private readonly demo = demoPovoleno(readSecrets());
  private readonly vyhodnocene = new Set<string>();
  private readonly pripojeno = new Map<string, boolean>();
  private readonly souborH: string;
  private readonly souborL: string;
  /** běžící vyhodnocení (testy na ně čekají) */
  readonly beh = new Set<Promise<unknown>>();

  constructor(private readonly d: ZavislostiUceni) {
    // Původní soubory mohou obsahovat celé věty z rozhovorů. Neotvírat ani nepřepisovat.
    this.vynechano = ['hodnoceni.jsonl', 'lekce.json'].some((jmeno) => existsSync(path.join(d.dataDir, jmeno)));
    const slozka = path.join(d.dataDir, 'statistiky', this.demo ? 'uceni-demo' : 'uceni');
    this.souborH = path.join(slozka, 'hodnoceni.jsonl');
    this.souborL = path.join(slozka, 'lekce.json');
    for (const radek of nactiRadky(this.souborH)) {
      const h = UlozeneHodnoceni.safeParse(radek);
      if (!h.success || (h.data.demo && !this.demo) || this.vyhodnocene.has(h.data.id)) continue;
      this.hodnoceni.push(vycistit(h.data));
      this.vyhodnocene.add(h.data.id);
    }
    const obsah = nactiText(this.souborL);
    if (obsah || existsSync(this.souborL)) {
      try {
        const stav = StavSouboru.parse(JSON.parse(obsah));
        const lekce = spocitatLekce(this.hodnoceni, new Set());
        const platne = stav.verze.every((v, i) => {
          if (v.cislo !== i + 1) return false;
          if (v.odvolano) return v.text === '' && i > 0 && !stav.verze[i - 1].odvolano;
          return platnaVerze(v.text, lekce);
        });
        if (platne) this.stav = stav;
        if (!platne || stav.vynechano) this.vynechano = true;
      } catch {
        this.vynechano = true;
      }
    }
    this.prepocitat();
  }

  private ulozit(stav: StavSouboru) {
    if (this.vynechano && !stav.verze.length) stav.vynechano = true;
    zapisAtomicky(this.souborL, JSON.stringify(stav));
    this.stav = stav;
    this.prepocitat();
  }

  private prepocitat(): void {
    this.lekce = spocitatLekce(this.hodnoceni, new Set(this.stav.vypnute));
    this.revize = randomUUID();
  }

  /* ---------------------------------------------------------- zachycení + vyhodnocení */

  /** volat PŘED smazáním přepisu (Vrátit, souhrn po hotovo); zachytí synchronně, vyhodnotí na pozadí */
  zachytit(zarizeni: string): void {
    const n = this.d.aktivni(zarizeni);
    if (!n || n.anonymizovano || (!n.dite_jmeno && !n.casova_osa.length)) return;
    const id = otisk(n.id);
    if (this.vyhodnocene.has(id)) return;
    this.vyhodnocene.add(id);
    const od = Date.parse(n.zacatek);
    const podklad: Podklad = {
      navsteva: n,
      repliky: this.d.prepis(zarizeni)
        .filter((u): u is Extract<UlozenaUdalost, { typ: 'replika' }> => u.typ === 'replika' && Date.parse(u.cas) >= od)
        .map((u) => ({ kdo: u.kdo, text: u.text })),
      upozorneni: this.d.upozorneni().filter((u) => u.zarizeni === zarizeni && Date.parse(u.cas) >= od),
    };
    const p = this.vyhodnotitAUlozit(podklad, id)
      .catch(() => this.vyhodnocene.delete(id))
      .finally(() => this.beh.delete(p));
    this.beh.add(p);
  }

  private async vyhodnotitAUlozit(p: Podklad, id: string): Promise<void> {
    const h = await vyhodnotit(p, this.d.apiKey());
    if (!h) { this.vyhodnocene.delete(id); return; }
    const { vek: _vek, ...statistika } = h;
    const cas = new Date().toISOString();
    if (h.dulezite) {
      this.pridat({ id, cas, vysetreni: 'jine', strach_pred: null, strach_po: null,
        fungovalo: [], nefungovalo: [], chyby_huga: [], dulezite: true });
    } else {
      this.pridat({ ...statistika, id, cas });
    }
  }

  private pridat(h: UlozeneHodnoceni): void {
    const zaznam = vycistit(UlozeneHodnoceni.parse(h));
    pridejRadek(this.souborH, zaznam);
    this.hodnoceni.push(zaznam);
    this.prepocitat();
  }

  /** Starší start Centra předává tento dotaz profilu. Sdílené lekce nejsou osobní paměť. */
  coNefungovalo(_patient: string, _oddeleni?: string): string[] { return []; }

  /** onChange: souhrn po hotovo → zachytit; medvídek se právě připojil → poslat schválené lekce */
  zmeneno(): void {
    for (const [id, n] of Object.entries(this.d.aktivniVsechny())) {
      if (n.stav === 'hotovo' && n.souhrn) this.zachytit(id);
    }
    // undefined = první spuštění, '' = požádat o odstranění dříve zaslaných rad.
    const text = this.stav.verze.at(-1)?.text ?? (this.vynechano ? '' : undefined);
    for (const id of this.d.idZarizeni()) {
      const ted = Boolean(this.d.spojeni(id)?.pripojeno);
      const nove = ted && !this.pripojeno.get(id);
      this.pripojeno.set(id, ted);
      if (nove && text !== undefined) this.d.posliConfig(id, { lekce: text });
    }
  }

  /* ---------------------------------------------------------- lekce */

  stavUceni(): StavUceni {
    const posledni = this.hodnoceni.at(-1)?.cas ?? null;
    const schvaleno = this.stav.verze.at(-1) ?? null;
    return {
      demo: this.demo && demoPovoleno(readSecrets()),
      vynechano: this.vynechano,
      hodnoceni: { celkem: this.hodnoceni.length, dulezite: this.hodnoceni.filter((h) => h.dulezite).length, posledni },
      lekce: structuredClone(this.lekce), revize: this.revize, navrh: textSablonou(this.lekce),
      schvaleno: schvaleno && !schvaleno.odvolano ? { ...schvaleno } : null,
      historie: this.stav.verze.map(({ text: _t, ...v }) => v).reverse(),
    };
  }

  async pregenerovat(): Promise<StavUceni> {
    this.prepocitat();
    return this.stavUceni();
  }

  upravit(id: string, z: { zapnuto: boolean }): StavUceni {
    if (!this.lekce.some((l) => l.id === id)) throw new StorageError(404, 'Lekce neexistuje.');
    const vypnute = new Set(this.stav.vypnute);
    if (z.zapnuto) vypnute.delete(id);
    else vypnute.add(id);
    this.ulozit({ ...this.stav, vypnute: [...vypnute] });
    return this.stavUceni();
  }

  /** Kontrola, uložení i změna revize proběhnou synchronně před rozesláním. */
  schvalit(text: string, kdo: string, revize: string): StavUceni {
    const navrh = textSablonou(this.lekce);
    const puvodni = this.stav.verze.at(-1)?.text;
    const odvolat = text === '' && !!puvodni && this.lekce.every((l) => !l.zapnuto);
    if ((!navrh && !odvolat) || text !== navrh || revize !== this.revize || text === puvodni) {
      throw new StorageError(409, 'Návrh se změnil nebo už byl schválen. Obnovte seznam a znovu zkontrolujte rady.');
    }
    const verze: VerzeLekci = {
      cislo: this.stav.verze.length + 1, cas: new Date().toISOString(), kdo, text: navrh,
      ...(odvolat ? { odvolano: true } : {}),
    };
    this.ulozit({ vypnute: this.stav.vypnute, verze: [...this.stav.verze, verze] });
    for (const id of this.d.idZarizeni()) {
      if (this.d.spojeni(id)?.pripojeno) {
        this.pripojeno.set(id, true);
        this.d.posliConfig(id, { lekce: navrh });
      }
    }
    return this.stavUceni();
  }

  verze(cislo: number): VerzeLekci | undefined {
    const verze = this.stav.verze.find((v) => v.cislo === cislo);
    return verze && { ...verze };
  }

  /** demo: ~12 anonymních hodnocení → 4–6 lekcí ke schválení (podruhé nic nepřidá) */
  naplnitDemo(): number {
    if (!this.demo || !demoPovoleno(readSecrets()) || this.hodnoceni.some((h) => h.demo)) return 0;
    const H = (vysetreni: UlozeneHodnoceni['vysetreni'], pred: number, po: number, f: string[], n: string[], c: string[]) => ({ vysetreni, pred, po, f, n, c });
    const data = [
      H('odber', 4, 1, ['počítání nahlas při vpichu', 'dívat se jinam'], [], ['řekl nebolí to']),
      H('odber', 5, 2, ['počítání nahlas při vpichu'], ['nabídka pohádky ve chvíli, kdy dítě plakalo'], []),
      H('odber', 3, 1, ['dívat se jinam', 'pochvala po vpichu'], [], ['dvě otázky najednou']),
      H('odber', 5, 3, [], ['nabídka pohádky ve chvíli, kdy dítě plakalo'], ['řekl nebolí to']),
      H('odber', 4, 1, ['počítání nahlas při vpichu'], [], []),
      H('odber', 4, 2, ['pohádka'], [], []),
      H('ekg', 3, 0, ['hra na sochu'], [], []),
      H('ekg', 4, 1, ['hra na sochu', 'nálepky nejdřív medvídkovi'], [], []),
      H('ekg', 2, 0, [], [], []),
      H('uzv', 4, 1, ['upozornit předem na studený gel'], [], []),
      H('uzv', 5, 2, ['upozornit předem na studený gel', 'hledat obrázek na obrazovce'], [], []),
      H('uzv', 3, 1, ['upozornit předem na studený gel'], ['dlouhé vysvětlování'], []),
    ];
    data.forEach((x, i) => this.pridat({
      id: otisk('demo-' + i), cas: new Date(Date.now() - (data.length - i) * 3_600_000).toISOString(), demo: true,
      vysetreni: x.vysetreni, strach_pred: x.pred, strach_po: x.po, fungovalo: x.f, nefungovalo: x.n, chyby_huga: x.c, dulezite: false,
    }));
    return data.length;
  }

  routes(): FastifyPluginAsync {
    return async (app) => {
      app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
      app.addHook('onRequest', async (request, reply) => { reply.header('Cache-Control', 'no-store'); return requireUzivatel(request, reply); });
      app.get('/api/uceni', async () => this.stavUceni());
      app.post('/api/uceni/pregenerovat', { onRequest: requireSpravce }, async () => this.pregenerovat());
      const Uprava = z.object({ zapnuto: z.boolean() }).strict();
      app.put<{ Params: { id: string } }>('/api/uceni/lekce/:id', { onRequest: requireSpravce }, async (request) => {
        const r = this.upravit(request.params.id, validBody(Uprava, request.body));
        zaznamenatCinnost(request, { akce: 'lekce_upraveny', popis: 'Lekce Huga upravena' });
        return r;
      });
      const Schvaleni = z.object({
        revize: z.string().uuid(),
        text: z.string().max(LEKCE_MAX, `Nejvýše ${LEKCE_MAX} znaků.`)
          .refine((t) => t.split('\n').filter((r) => r.trim()).length <= MAX_ODRAZEK, `Nejvýše ${MAX_ODRAZEK} odrážek.`),
      }).strict();
      app.post('/api/uceni/schvalit', { onRequest: requireSpravce }, async (request) => {
        const { text, revize } = validBody(Schvaleni, request.body);
        const r = this.schvalit(text, request.uzivatel!.jmeno, revize);
        const popis = text ? 'Lekce Huga schváleny' : 'Lekce Huga odvolány';
        zaznamenatCinnost(request, { akce: 'lekce_schvaleny', popis: popis + ' (verze ' + r.historie[0].cislo + ')' });
        return r;
      });
      app.get<{ Params: { cislo: string } }>('/api/uceni/verze/:cislo', async (request) => {
        const v = this.verze(Number(request.params.cislo));
        if (!v) throw new StorageError(404, 'Verze neexistuje.');
        return v;
      });
      app.post('/api/uceni/demo', { onRequest: requireSpravce }, async () => {
        if (!this.demo || !demoPovoleno(readSecrets())) throw new StorageError(403, 'Ukázková data lze přidat jen ve zkušebním režimu.');
        const pridano = this.naplnitDemo();
        await this.pregenerovat();
        return { pridano };
      });
    };
  }
}
