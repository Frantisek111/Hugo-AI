/**
 * FÁZE 10: „Hugo se učí z minulých rozhovorů“ (kontrakt shared/uceni.ts). Zachytí rozhovor při Vrátit / souhrnu po hotovo
 * (dřív, než se přepis smaže), na pozadí ho vyhodnotí, z hodnocení skládá lekce a medvídkům posílá jen schválenou verzi
 * (config lekce po každém připojení a po schválení).
 */
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { LEKCE_MAX, MAX_ODRAZEK, type Lekce, type StavUceni, type UlozeneHodnoceni, type VerzeLekci } from '../../shared/uceni.js';
import type { SpojeniZarizeni, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { nactiRadky, nactiText, pridejRadek, zapisAtomicky } from '../events/soubory.js';
import { sendApiError } from '../routes/stav.js';
import { demoPovoleno } from '../podminky.js';
import { readSecrets } from '../secrets.js';
import { StorageError, validBody } from '../storage/index.js';
import { requireSpravce, requireUzivatel, zaznamenatCinnost } from '../ucty/pristup.js';
import { vyhodnotit, type Podklad } from './hodnoceni.js';
import { navrhnoutText, spocitatLekce, zkratitLekce } from './lekce.js';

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
  /** IRIS HUGO.Pamet (Druh 'hodnoceni'); chyba se ignoruje */
  doPameti?: (z: { patient: string; vysetreni: string; text: string; oddeleni?: string }) => Promise<void>;
}

interface StavSouboru { lekce: Record<string, Pick<Lekce, 'zapnuto' | 'upraveno' | 'text'>>; navrh: string; verze: VerzeLekci[] }

export class Uceni {
  private hodnoceni: UlozeneHodnoceni[];
  private stav: StavSouboru;
  private lekce: Lekce[] = [];
  private readonly vyhodnocene = new Set<string>();
  private readonly pripojeno = new Map<string, boolean>();
  private readonly souborH: string;
  private readonly souborL: string;
  /** běžící vyhodnocení (testy na ně čekají) */
  readonly beh = new Set<Promise<unknown>>();

  constructor(private readonly d: ZavislostiUceni) {
    this.souborH = path.join(d.dataDir, 'hodnoceni.jsonl');
    this.souborL = path.join(d.dataDir, 'lekce.json');
    this.hodnoceni = nactiRadky(this.souborH).filter((r): r is UlozeneHodnoceni => Boolean(r && (r as UlozeneHodnoceni).id));
    for (const h of this.hodnoceni) this.vyhodnocene.add(h.navsteva);
    try { this.stav = JSON.parse(nactiText(this.souborL) || 'null') ?? { lekce: {}, navrh: '', verze: [] }; } catch { this.stav = { lekce: {}, navrh: '', verze: [] }; }
    this.prepocitat();
  }

  private ulozit() { zapisAtomicky(this.souborL, JSON.stringify(this.stav)); }

  private prepocitat(): void {
    this.lekce = spocitatLekce(this.hodnoceni, new Map(Object.entries(this.stav.lekce)));
  }

  /* ---------------------------------------------------------- zachycení + vyhodnocení */

  /** volat PŘED smazáním přepisu (Vrátit, souhrn po hotovo); zachytí synchronně, vyhodnotí na pozadí */
  zachytit(zarizeni: string): void {
    const n = this.d.aktivni(zarizeni);
    if (!n || (!n.dite_jmeno && !n.casova_osa.length) || this.vyhodnocene.has(n.id)) return;
    this.vyhodnocene.add(n.id);
    const od = Date.parse(n.zacatek);
    const podklad: Podklad = {
      navsteva: n,
      repliky: this.d.prepis(zarizeni)
        .filter((u): u is Extract<UlozenaUdalost, { typ: 'replika' }> => u.typ === 'replika' && Date.parse(u.cas) >= od)
        .map((u) => ({ kdo: u.kdo, text: u.text })),
      upozorneni: this.d.upozorneni().filter((u) => u.zarizeni === zarizeni && Date.parse(u.cas) >= od),
    };
    const p = this.vyhodnotitAUlozit(podklad).finally(() => this.beh.delete(p));
    this.beh.add(p);
  }

  private async vyhodnotitAUlozit(p: Podklad): Promise<void> {
    const h = await vyhodnotit(p, this.d.apiKey());
    if (!h) { this.vyhodnocene.delete(p.navsteva.id); return; }
    const zaznam: UlozeneHodnoceni = {
      ...h, id: randomUUID(), cas: new Date().toISOString(), navsteva: p.navsteva.id, oddeleni: p.navsteva.oddeleni,
      ...(p.navsteva.fhir_patient ? { patient: p.navsteva.fhir_patient } : {}),
    };
    this.pridat(zaznam);
  }

  private pridat(h: UlozeneHodnoceni): void {
    pridejRadek(this.souborH, h);
    this.hodnoceni.push(h);
    this.prepocitat();
    if (!h.dulezite && this.d.doPameti) {
      const text = [h.fungovalo.length ? `Fungovalo: ${h.fungovalo.join(', ')}.` : '', h.nefungovalo.length ? `Nefungovalo: ${h.nefungovalo.join(', ')}.` : '',
        h.chyby_huga.length ? `Chyby: ${h.chyby_huga.join(', ')}.` : ''].filter(Boolean).join(' ');
      if (text) void this.d.doPameti({ oddeleni: h.oddeleni, patient: h.patient ?? `navsteva:${h.navsteva}`, vysetreni: h.vysetreni, text: `${h.vek} let, strach ${h.strach_pred ?? '?'}→${h.strach_po ?? '?'}. ${text}` }).catch(() => undefined);
    }
  }

  /** profil dítěte: co u něj minule nefungovalo (bez důležitých) */
  coNefungovalo(patient: string, oddeleni?: string): string[] {
    return [...new Set(this.hodnoceni.filter((h) => h.patient === patient && !h.dulezite && (!oddeleni || h.oddeleni === oddeleni))
      .flatMap((h) => [...h.nefungovalo, ...h.chyby_huga]))].slice(0, 5);
  }

  /** onChange: souhrn po hotovo → zachytit; medvídek se právě připojil → poslat schválené lekce */
  zmeneno(): void {
    for (const [id, n] of Object.entries(this.d.aktivniVsechny())) {
      if (n.stav === 'hotovo' && n.souhrn && !this.vyhodnocene.has(n.id)) this.zachytit(id);
    }
    const text = this.stav.verze.at(-1)?.text;
    for (const id of this.d.idZarizeni()) {
      const ted = Boolean(this.d.spojeni(id)?.pripojeno);
      if (ted && !this.pripojeno.get(id) && text) this.d.posliConfig(id, { lekce: text });
      this.pripojeno.set(id, ted);
    }
  }

  /* ---------------------------------------------------------- lekce */

  stavUceni(): StavUceni {
    const posledni = this.hodnoceni.at(-1)?.cas ?? null;
    const schvaleno = this.stav.verze.at(-1) ?? null;
    return {
      demo: demoPovoleno(readSecrets()),
      hodnoceni: { celkem: this.hodnoceni.length, dulezite: this.hodnoceni.filter((h) => h.dulezite).length, posledni },
      lekce: this.lekce, navrh: this.stav.navrh, schvaleno,
      historie: this.stav.verze.map(({ text: _t, ...v }) => v).reverse(),
    };
  }

  async pregenerovat(): Promise<StavUceni> {
    this.prepocitat();
    this.stav.navrh = await navrhnoutText(this.lekce, this.stav.verze.at(-1)?.text ?? null, this.d.apiKey());
    this.ulozit();
    return this.stavUceni();
  }

  upravit(id: string, z: { zapnuto?: boolean; text?: string }): StavUceni {
    const l = this.lekce.find((x) => x.id === id);
    if (!l) throw new StorageError(404, 'Lekce neexistuje.');
    const st = this.stav.lekce[id] ?? { zapnuto: l.zapnuto, upraveno: l.upraveno, text: l.text };
    if (z.zapnuto !== undefined) st.zapnuto = z.zapnuto;
    if (z.text !== undefined && z.text.trim() && z.text.trim() !== l.text) { st.text = z.text.trim().slice(0, 200); st.upraveno = true; }
    this.stav.lekce[id] = st;
    this.ulozit();
    this.prepocitat();
    return this.stavUceni();
  }

  /** nová verze; všem připojeným medvídkům hned */
  schvalit(text: string, kdo: string): StavUceni {
    const t = zkratitLekce(text.trim());
    const verze: VerzeLekci = { cislo: (this.stav.verze.at(-1)?.cislo ?? 0) + 1, cas: new Date().toISOString(), kdo, text: t };
    this.stav.verze.push(verze);
    this.ulozit();
    for (const id of this.d.idZarizeni()) if (this.d.spojeni(id)?.pripojeno) this.d.posliConfig(id, { lekce: t });
    return this.stavUceni();
  }

  verze(cislo: number): VerzeLekci | undefined {
    return this.stav.verze.find((v) => v.cislo === cislo);
  }

  /** demo: ~12 anonymních hodnocení → 4–6 lekcí ke schválení (podruhé nic nepřidá) */
  naplnitDemo(): number {
    if (this.hodnoceni.some((h) => h.demo)) return 0;
    const H = (vysetreni: UlozeneHodnoceni['vysetreni'], vek: UlozeneHodnoceni['vek'], pred: number, po: number, f: string[], n: string[], c: string[]) => ({ vysetreni, vek, pred, po, f, n, c });
    const data = [
      H('odber', '5-7', 4, 1, ['počítání nahlas při vpichu', 'dívat se jinam'], [], ['řekl nebolí to']),
      H('odber', '3-4', 5, 2, ['počítání nahlas při vpichu'], ['nabídka pohádky ve chvíli, kdy dítě plakalo'], []),
      H('odber', '8-10', 3, 1, ['dívat se jinam', 'pochvala po vpichu'], [], ['dvě otázky najednou']),
      H('odber', '5-7', 5, 3, [], ['nabídka pohádky ve chvíli, kdy dítě plakalo'], ['řekl nebolí to']),
      H('odber', '5-7', 4, 1, ['počítání nahlas při vpichu', 'maminka drží za ruku'], [], []),
      H('odber', '3-4', 4, 2, ['tatínek vypráví o výletě'], [], []),
      H('ekg', '5-7', 3, 0, ['hra na sochu'], [], []),
      H('ekg', '3-4', 4, 1, ['hra na sochu', 'nálepky nejdřív medvídkovi'], [], []),
      H('ekg', '8-10', 2, 0, ['vysvětlit, že EKG je fotka srdíčka'], [], []),
      H('uzv', '5-7', 4, 1, ['upozornit předem na studený gel'], [], []),
      H('uzv', '3-4', 5, 2, ['upozornit předem na studený gel', 'hledat obrázek na obrazovce'], [], []),
      H('uzv', '8-10', 3, 1, ['upozornit předem na studený gel'], ['dlouhé vysvětlování'], []),
    ];
    data.forEach((x, i) => this.pridat({
      id: randomUUID(), cas: new Date(Date.now() - (data.length - i) * 3_600_000).toISOString(), navsteva: `demo-${i + 1}`, demo: true,
      vysetreni: x.vysetreni, vek: x.vek, strach_pred: x.pred, strach_po: x.po, fungovalo: x.f, nefungovalo: x.n, chyby_huga: x.c, dulezite: false,
    }));
    return data.length;
  }

  routes(): FastifyPluginAsync {
    return async (app) => {
      app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
      app.addHook('onRequest', async (request, reply) => { reply.header('Cache-Control', 'no-store'); return requireUzivatel(request, reply); });
      app.get('/api/uceni', async () => this.stavUceni());
      app.post('/api/uceni/pregenerovat', { onRequest: requireSpravce }, async () => this.pregenerovat());
      const Uprava = z.object({ zapnuto: z.boolean().optional(), text: z.string().max(200).optional() }).strict();
      app.put<{ Params: { id: string } }>('/api/uceni/lekce/:id', { onRequest: requireSpravce }, async (request) => {
        const r = this.upravit(request.params.id, validBody(Uprava, request.body));
        zaznamenatCinnost(request, { akce: 'lekce_upraveny', popis: 'Lekce Huga upravena' });
        return r;
      });
      const Schvaleni = z.object({
        text: z.string().trim().min(1, 'Text je prázdný.').max(LEKCE_MAX, `Nejvýše ${LEKCE_MAX} znaků.`)
          .refine((t) => t.split('\n').filter((r) => r.trim()).length <= MAX_ODRAZEK, `Nejvýše ${MAX_ODRAZEK} odrážek.`),
      }).strict();
      app.post('/api/uceni/schvalit', { onRequest: requireSpravce }, async (request) => {
        const { text } = validBody(Schvaleni, request.body);
        const r = this.schvalit(text, request.uzivatel!.jmeno);
        zaznamenatCinnost(request, { akce: 'lekce_schvaleny', popis: `Lekce Huga schváleny (verze ${r.schvaleno?.cislo})` });
        return r;
      });
      app.get<{ Params: { cislo: string } }>('/api/uceni/verze/:cislo', async (request) => {
        const v = this.verze(Number(request.params.cislo));
        if (!v) throw new StorageError(404, 'Verze neexistuje.');
        return v;
      });
      app.post('/api/uceni/demo', { onRequest: requireSpravce }, async () => {
        if (!demoPovoleno(readSecrets())) throw new StorageError(403, 'Ukázková data lze přidat jen ve zkušebním režimu.');
        const pridano = this.naplnitDemo();
        await this.pregenerovat();
        return { pridano };
      });
    };
  }
}
