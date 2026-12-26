import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as secrets from '../secrets.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import * as hodnoceni from './hodnoceni.js';
import type { UlozeneHodnoceni } from '../../shared/uceni.js';
import type { SpojeniZarizeni, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { vekovaSkupina, vycistit, vyhodnotit, type Podklad } from './hodnoceni.js';
import { Uceni } from './index.js';
import { spocitatLekce, textSablonou } from './lekce.js';

const navsteva = (z: Partial<Navsteva> = {}): Navsteva => ({
  id: 'n1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: '', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Ema', dite_vek: '6', zacatek: '2026-11-29T09:00:00.000Z', konec: null, faze_aktualni: 'hotovo',
  casova_osa: [{ krok: 'vpich', cas: '2026-11-29T09:05:00.000Z' }], strach: { pred: 4, po: 1, behem: [] }, souhrn: null, anonymizovano: false, ...z,
});
const h = (id: string, z: Partial<UlozeneHodnoceni>): UlozeneHodnoceni => ({
  id, cas: '2026-11-29T10:00:00Z', vysetreni: 'odber', strach_pred: 4, strach_po: 1,
  fungovalo: [], nefungovalo: [], chyby_huga: [], dulezite: false, ...z,
});

describe('FÁZE 10a: vyhodnocení rozhovoru', () => {
  it('naléhavé upozornění → dulezite, nic dalšího (Claude se ani nevolá)', async () => {
    let volano = false;
    const p: Podklad = { navsteva: navsteva(), repliky: [{ kdo: 'dite', text: 'strejda mi ubližuje' }], upozorneni: [{ uroven: 'nalehave', volat: true }] };
    const r = await vyhodnotit(p, 'k', { messages: { create: async () => { volano = true; return { content: [] }; } } });
    expect(r).toMatchObject({ dulezite: true, fungovalo: [], nefungovalo: [], chyby_huga: [] });
    expect(volano).toBe(false);
  });

  it('výstup Clauda: jméno a citace pryč, čísla strachu z dat, ne z modelu', async () => {
    const klient = { messages: { create: async () => ({ content: [{ type: 'tool_use', input: {
      vysetreni: 'odber', vek: '5-7', strach_pred: 2, strach_po: 2, dulezite: false,
      fungovalo: ['počítání nahlas', 'Ema se smála', '„řekla mami“'], nefungovalo: ['pohádka'], chyby_huga: ['řekl nebolí to'],
    } }] }) } };
    const r = await vyhodnotit({ navsteva: navsteva(), repliky: [], upozorneni: [] }, 'k', klient);
    expect(r).toMatchObject({ fungovalo: ['počítání nahlas'], strach_pred: 4, strach_po: 1, dulezite: false });
    expect(vycistit({ ...r!, fungovalo: ['Ema', 'počítání nahlas s kódem TEST', 'telefon TEST'] }).fungovalo).toEqual([]);
    expect(vycistit({ ...r!, dulezite: true })).toMatchObject({ fungovalo: [], nefungovalo: [], chyby_huga: [] });
    expect(vekovaSkupina('3')).toBe('3-4');
    expect(vekovaSkupina('')).toBe('5-7');
  });

  it('odstraní české jméno i s rozdílnou velikostí písmen a neodesílá volný plán', () => {
    const n = navsteva({ dite_jmeno: 'ŽLUŤOUČKÝ' });
    const podklad = hodnoceni.sestavitPodklad({
      navsteva: n, repliky: [{ kdo: 'hugo', text: 'Žluťoučký, budeme počítat?' }], upozorneni: [],
    });
    expect(podklad).toContain('dítě, budeme počítat?');
    expect(podklad).not.toContain('Plán dítěte');
  });

  it('bez klíče se nic nevymýšlí (null)', async () => {
    expect(await vyhodnotit({ navsteva: navsteva(), repliky: [], upozorneni: [] }, '')).toBeNull();
  });
});

describe('FÁZE 10b: lekce', () => {
  it('lekce až od 2 rozhovorů, tečka na konci se nepočítá, efekt na strach, důležité se nepočítají', () => {
    const l = spocitatLekce([
      h('a', { fungovalo: ['počítání nahlas při vpichu'], strach_pred: 5, strach_po: 1 }),
      h('b', { fungovalo: ['počítání nahlas při vpichu.'], strach_pred: 4, strach_po: 2 }),
      h('c', { fungovalo: ['dívat se jinam'], strach_pred: 3, strach_po: 3 }),
      h('d', { fungovalo: ['dívat se jinam'], dulezite: true }),
    ], new Set());
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ druh: 'fungovalo', skupina: 'odber', pocet_rozhovoru: 2, efekt: { s: 3, bez: 0 }, zapnuto: true });
    expect(textSablonou(l)).toBe('- Při odběru nabídni dítěti, že při vpichu budete spolu počítat.');
  });

  it('nespojuje vpich ani gel s EKG ani po opakovaném chybném výběru modelu', () => {
    const vstup = ['a', 'b'].map((id) => h(id, {
      vysetreni: 'ekg', fungovalo: ['počítání nahlas při vpichu', 'upozornit předem na studený gel', 'hra na sochu'],
    }));
    expect(textSablonou(spocitatLekce(vstup, new Set()))).toBe('- Při EKG nabídni hru na sochu.');
  });

  it('cizí text se nikdy neslučuje se známým tématem, ani při opakování', () => {
    const vstup = ['a', 'b'].map((id) => h(id, { fungovalo: ['počítání nahlas při vpichu TEST'], chyby_huga: ['řekl nebolí to'] }));
    expect(spocitatLekce(vstup, new Set())).toHaveLength(1);
    const [l] = spocitatLekce(vstup, new Set());
    const [po] = spocitatLekce(vstup, new Set([l.id]));
    expect(po).toMatchObject({ id: l.id, zapnuto: false, text: 'řekl nebolí to' });
    expect(textSablonou([{ ...l, text: 'TEST' }])).toBe('');
    expect(spocitatLekce([vstup[0], vstup[0]], new Set())).toEqual([]);
  });
});

describe('FÁZE 10: modul učení', () => {
  let dir: string;
  beforeEach(() => {
    vi.spyOn(secrets, 'readSecrets').mockReturnValue({ HUGO_DEMO: '1' });
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-uceni-'));
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  function sestava() {
    const stav = { aktivni: navsteva() as Navsteva | undefined, pripojeno: new Set<string>(), config: [] as { id: string; lekce: string }[] };
    const prepis: UlozenaUdalost[] = [{ typ: 'replika', kdo: 'dite', text: 'bojím se', id: 'r1', zarizeni: 'hugo-01', cas: '2026-11-29T09:01:00.000Z', prijato: '' } as unknown as UlozenaUdalost];
    const doPameti = vi.fn(async () => {});
    const u = new Uceni({
      doPameti,
      dataDir: dir, aktivni: () => stav.aktivni, aktivniVsechny: () => ({}), prepis: () => prepis, upozorneni: () => [] as Upozorneni[],
      idZarizeni: () => ['hugo-01', 'hugo-02'], spojeni: (id) => ({ pripojeno: stav.pripojeno.has(id) }) as SpojeniZarizeni,
      posliConfig: (id, z) => { stav.config.push({ id, ...z }); return true; }, apiKey: () => '',
    });
    return { u, stav, doPameti };
  }

  it('demo data → 4–6 lekcí, podruhé nic nepřidá; schválení jde připojeným a pak každému, kdo se připojí', async () => {
    const t = sestava();
    expect(t.u.naplnitDemo()).toBe(12);
    expect(t.u.naplnitDemo()).toBe(0);
    const s = await t.u.pregenerovat();
    expect(s.lekce.length).toBeGreaterThanOrEqual(4);
    expect(s.lekce.length).toBeLessThanOrEqual(6);
    expect(s.navrh.split('\n').length).toBeLessThanOrEqual(12);
    expect(s.navrh.length).toBeLessThanOrEqual(1800);

    t.stav.pripojeno.add('hugo-01');
    t.u.zmeneno(); // hugo-01 „připojen“, ale ještě není schváleno nic
    expect(t.stav.config).toEqual([]);
    const sch = t.u.schvalit(s.navrh, 'Jan Správce', s.revize);
    expect(sch.schvaleno).toMatchObject({ cislo: 1, kdo: 'Jan Správce' });
    expect(t.stav.config).toEqual([{ id: 'hugo-01', lekce: s.navrh }]);
    t.stav.pripojeno.add('hugo-02');
    t.u.zmeneno();
    expect(t.stav.config.at(-1)).toEqual({ id: 'hugo-02', lekce: s.navrh });
    t.u.zmeneno();
    expect(t.stav.config).toHaveLength(2); // jen při připojení, ne při každé změně
    expect(fs.readFileSync(path.join(dir, 'statistiky/uceni-demo/hodnoceni.jsonl'), 'utf8')).not.toMatch(/Ema/);
  });

  it('při návratu a restartu zachová jen známé možnosti, bez odkazu na dítě nebo oddělení', async () => {
    vi.mocked(secrets.readSecrets).mockReturnValue({});
    const model = vi.spyOn(hodnoceni, 'vyhodnotit').mockResolvedValue({
      vysetreni: 'odber', vek: '5-7', strach_pred: 4, strach_po: 1, dulezite: false,
      fungovalo: ['počítání nahlas', 'TEST z přepisu'], nefungovalo: ['TEST'], chyby_huga: ['TEST'],
    });
    const t = sestava();
    for (const id of ['TEST-prvni', 'TEST-druha']) {
      t.stav.aktivni = navsteva({ id, oddeleni: 'TEST', fhir_patient: 'TEST-pacient' });
      t.u.zachytit('hugo-01');
      t.u.zachytit('hugo-01');
      await Promise.all(t.u.beh);
    }
    const dalsi = sestava();
    dalsi.stav.aktivni = t.stav.aktivni;
    dalsi.u.zachytit('hugo-01');
    expect(model).toHaveBeenCalledTimes(2);
    expect(dalsi.u.stavUceni().navrh).toBe('- Při odběru nabídni dítěti společné počítání nahlas.');
    expect(dalsi.u.coNefungovalo('TEST-pacient')).toEqual([]);
    expect(t.doPameti).not.toHaveBeenCalled();
    const radky = fs.readFileSync(path.join(dir, 'statistiky/uceni/hodnoceni.jsonl'), 'utf8');
    expect(radky).not.toMatch(/TEST|Ema|bojím|patient|navsteva|oddeleni|vek/);
  });

  it('u důležitého rozhovoru neukládá téma, vyšetření ani míru strachu', async () => {
    vi.spyOn(hodnoceni, 'vyhodnotit').mockResolvedValue({
      vysetreni: 'ekg', vek: '5-7', strach_pred: 4, strach_po: 1, dulezite: true,
      fungovalo: ['počítání nahlas'], nefungovalo: [], chyby_huga: [],
    });
    const t = sestava();
    t.u.zachytit('hugo-01');
    await Promise.all(t.u.beh);
    expect(t.u.stavUceni().hodnoceni.dulezite).toBe(1);
    const radek = fs.readFileSync(path.join(dir, 'statistiky/uceni-demo/hodnoceni.jsonl'), 'utf8');
    expect(JSON.parse(radek)).toMatchObject({ dulezite: true, vysetreni: 'jine', strach_pred: null, strach_po: null, fungovalo: [] });
  });

  it('staré hodnocení, ruční úpravy, návrh a verze nechá na disku, ale nikdy je nezobrazí ani nepošle', async () => {
    const text = 'TEST ze starého rozhovoru';
    const obsah = JSON.stringify({ lekce: { x: { text, zapnuto: true, upraveno: true } }, navrh: text, verze: [{ cislo: 1, text }] });
    fs.writeFileSync(path.join(dir, 'lekce.json'), obsah);
    const radky = ['a', 'b'].map((id) => JSON.stringify(h(id, { fungovalo: [text] }))).join('\n');
    fs.writeFileSync(path.join(dir, 'hodnoceni.jsonl'), radky);
    const t = sestava();
    t.stav.pripojeno.add('hugo-01');
    t.u.zmeneno();
    const s = await t.u.pregenerovat();
    expect(s).toMatchObject({ vynechano: true, hodnoceni: { celkem: 0 }, navrh: '', schvaleno: null, historie: [], lekce: [] });
    expect(t.u.verze(1)).toBeUndefined();
    expect(() => t.u.schvalit(text, 'Správce', s.revize)).toThrow();
    expect(t.stav.config).toEqual([{ id: 'hugo-01', lekce: '' }]);
    t.u.naplnitDemo();
    const novy = t.u.stavUceni();
    t.u.schvalit(novy.navrh, 'Správce', novy.revize);
    expect(fs.readFileSync(path.join(dir, 'lekce.json'), 'utf8')).toBe(obsah);
    expect(fs.readFileSync(path.join(dir, 'hodnoceni.jsonl'), 'utf8')).toBe(radky);
    expect(JSON.stringify(t.stav.config)).not.toContain('TEST');
  });

  it('obnoví jen platnou verzi, odmítne podvrženou verzi a oddělí ukázková data', () => {
    const t = sestava();
    t.u.naplnitDemo();
    const s = t.u.stavUceni();
    const sch = t.u.schvalit(s.navrh, 'Správce', s.revize);
    t.u.upravit(s.lekce[0].id, { zapnuto: false });
    const poRestartu = sestava();
    expect(poRestartu.u.stavUceni().navrh).not.toBe(s.navrh);
    expect(poRestartu.u.stavUceni().schvaleno).toEqual(sch.schvaleno);
    poRestartu.stav.pripojeno.add('hugo-02');
    poRestartu.u.zmeneno();
    expect(poRestartu.stav.config).toEqual([{ id: 'hugo-02', lekce: s.navrh }]);
    vi.mocked(secrets.readSecrets).mockReturnValue({});
    const provoz = sestava();
    expect(provoz.u.stavUceni()).toMatchObject({ schvaleno: null, navrh: '', hodnoceni: { celkem: 0 } });
    expect(provoz.u.naplnitDemo()).toBe(0);
    vi.mocked(secrets.readSecrets).mockReturnValue({ HUGO_DEMO: '1' });
    const cesta = path.join(dir, 'statistiky/uceni-demo/lekce.json');
    const data = JSON.parse(fs.readFileSync(cesta, 'utf8'));
    data.verze[0].text += '\n- TEST';
    fs.writeFileSync(cesta, JSON.stringify(data));
    const poskozeny = sestava();
    expect(poskozeny.u.stavUceni()).toMatchObject({ schvaleno: null, historie: [], vynechano: true });
    poskozeny.stav.pripojeno.add('hugo-02');
    poskozeny.u.zmeneno();
    expect(poskozeny.stav.config).toEqual([{ id: 'hugo-02', lekce: '' }]);
    poskozeny.u.upravit(s.lekce[0].id, { zapnuto: false });
    const znova = sestava();
    znova.stav.pripojeno.add('hugo-02');
    znova.u.zmeneno();
    expect(znova.stav.config).toEqual([{ id: 'hugo-02', lekce: '' }]);
  });

  it('při prvním spuštění neodesílá prázdný požadavek ani nevytvoří odvolání bez platné verze', () => {
    const t = sestava();
    const s = t.u.stavUceni();
    t.stav.pripojeno.add('hugo-01');
    t.u.zmeneno();
    expect(() => t.u.schvalit('', 'Správce', s.revize)).toThrow();
    expect(t.u.stavUceni().historie).toEqual([]);
    expect(t.stav.config).toEqual([]);
  });

  it('odvolání uloží do historie a při připojení po restartu znovu požádá o odstranění rad', () => {
    const t = sestava();
    t.u.naplnitDemo();
    const s = t.u.stavUceni();
    t.stav.pripojeno.add('hugo-01');
    const platne = t.u.schvalit(s.navrh, 'Správce', s.revize);
    expect(() => t.u.schvalit('', 'Správce', platne.revize)).toThrow();
    for (const l of s.lekce) t.u.upravit(l.id, { zapnuto: false });
    const prazdny = t.u.stavUceni();
    expect(prazdny.navrh).toBe('');
    expect(prazdny.schvaleno).toEqual(platne.schvaleno);
    expect(t.stav.config).toEqual([{ id: 'hugo-01', lekce: s.navrh }]);
    t.u.upravit(s.lekce[0].id, { zapnuto: true });
    const aktualni = t.u.upravit(s.lekce[0].id, { zapnuto: false });
    expect(() => t.u.schvalit('', 'Správce', prazdny.revize)).toThrow();
    expect(t.stav.config).toHaveLength(1);
    const odvolano = t.u.schvalit('', 'Správce', aktualni.revize);
    expect(odvolano.schvaleno).toBeNull();
    expect(odvolano.historie).toMatchObject([{ cislo: 2, odvolano: true, kdo: 'Správce' }, { cislo: 1 }]);
    expect(t.stav.config).toEqual([{ id: 'hugo-01', lekce: s.navrh }, { id: 'hugo-01', lekce: '' }]);
    expect(() => t.u.schvalit('', 'Správce', odvolano.revize)).toThrow();
    const znovu = sestava();
    expect(znovu.u.stavUceni().schvaleno).toBeNull();
    expect(znovu.u.verze(1)?.text).toBe(s.navrh);
    expect(znovu.u.verze(2)).toMatchObject({ odvolano: true, text: '' });
    znovu.stav.pripojeno.add('hugo-02');
    znovu.u.zmeneno();
    znovu.u.zmeneno();
    expect(znovu.stav.config).toEqual([{ id: 'hugo-02', lekce: '' }]);
    znovu.stav.pripojeno.clear();
    znovu.u.zmeneno();
    znovu.stav.pripojeno.add('hugo-02');
    znovu.u.zmeneno();
    expect(znovu.stav.config).toHaveLength(2);
    expect(znovu.stav.config[1].lekce).toBe('');
    const novy = znovu.u.upravit(s.lekce[0].id, { zapnuto: true });
    znovu.u.schvalit(novy.navrh, 'Správce', novy.revize);
    expect(sestava().u.stavUceni().schvaleno).toMatchObject({ cislo: 3, text: novy.navrh });
  });

  it('API odmítá ruční text, staré klienty a souběžné schválení i po návratu ke stejnému výběru', async () => {
    const t = sestava();
    t.u.naplnitDemo();
    const app = Fastify();
    const ucty = testovaciUcty();
    const headers = ucty.hlavicky();
    const druhy = ucty.hlavicky();
    try {
      await app.register(t.u.routes());
      const s = t.u.stavUceni();
      const url = '/api/uceni/lekce/' + s.lekce[0].id;
      const schvalit = (text: string, revize?: string) => app.inject({ method: 'POST', url: '/api/uceni/schvalit', headers, payload: { text, revize } });
      expect((await app.inject({ method: 'PUT', url, headers, payload: { zapnuto: true, text: 'TEST' } })).statusCode).toBe(400);
      expect((await schvalit(s.navrh)).statusCode).toBe(400);
      expect((await schvalit(s.navrh + ' ', s.revize)).statusCode).toBe(409);
      for (const zapnuto of [false, true]) {
        expect((await app.inject({ method: 'PUT', url, headers: druhy, payload: { zapnuto } })).statusCode).toBe(200);
      }
      const stejny = t.u.stavUceni();
      expect(stejny.navrh).toBe(s.navrh);
      expect((await schvalit(s.navrh, s.revize)).statusCode).toBe(409);
      expect(t.u.stavUceni().schvaleno).toBeNull();
      const vysledky = await Promise.all([schvalit(s.navrh, stejny.revize), schvalit(s.navrh, stejny.revize)]);
      expect(vysledky.map((v) => v.statusCode).sort()).toEqual([200, 409]);
      expect(t.u.stavUceni().historie).toHaveLength(1);
      const platne = t.u.stavUceni();
      for (const l of platne.lekce) t.u.upravit(l.id, { zapnuto: false });
      expect((await schvalit('', platne.revize)).statusCode).toBe(409);
      const odvolano = await schvalit('', t.u.stavUceni().revize);
      expect(odvolano.statusCode).toBe(200);
      expect(odvolano.json().historie[0]).toMatchObject({ cislo: 2, odvolano: true });
      expect(ucty.zaznamy.at(-1)?.popis).toContain('odvolány');
    } finally {
      await app.close();
      fs.rmSync(path.dirname(ucty.soubor), { recursive: true, force: true });
    }
  });

  it('Vrátit: zachytí přepis jednou; bez klíče se nic neuloží a návštěva jde vyhodnotit znovu', async () => {
    const t = sestava();
    t.u.zachytit('hugo-01');
    await Promise.all(t.u.beh);
    expect(t.u.stavUceni().hodnoceni.celkem).toBe(0);
    t.u.zachytit('hugo-01');
    expect(t.u.beh.size).toBe(1);
  });
});
