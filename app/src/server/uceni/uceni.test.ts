import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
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
  id, cas: '2026-11-29T10:00:00Z', navsteva: id, vysetreni: 'odber', vek: '5-7', strach_pred: 4, strach_po: 1,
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
    expect(vycistit({ ...r!, fungovalo: ['Ema'] }, 'Ema').fungovalo).toEqual([]);
    expect(vekovaSkupina('3')).toBe('3-4');
    expect(vekovaSkupina('')).toBe('5-7');
  });

  it('bez klíče se nic nevymýšlí (null)', async () => {
    expect(await vyhodnotit({ navsteva: navsteva(), repliky: [], upozorneni: [] }, '')).toBeNull();
  });
});

describe('FÁZE 10b: lekce', () => {
  it('lekce až od 2 rozhovorů, podobné formulace se sloučí, efekt na strach, důležité se nepočítají', () => {
    const l = spocitatLekce([
      h('a', { fungovalo: ['počítání nahlas při vpichu'], strach_pred: 5, strach_po: 1 }),
      h('b', { fungovalo: ['počítání nahlas při vpichu.'], strach_pred: 4, strach_po: 2 }),
      h('c', { fungovalo: ['dívat se jinam'], strach_pred: 3, strach_po: 3 }),
      h('d', { fungovalo: ['dívat se jinam'], dulezite: true }),
    ], new Map());
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ druh: 'fungovalo', skupina: 'odber', pocet_rozhovoru: 2, efekt: { s: 3, bez: 0 }, zapnuto: true });
    expect(textSablonou(l)).toMatch(/^- U odběru děti uklidní: počítání nahlas při vpichu\./);
  });

  it('ruční úprava a vypnutí přežijí přepočet (stabilní id)', () => {
    const vstup = [h('a', { chyby_huga: ['řekl nebolí to'] }), h('b', { chyby_huga: ['řekl nebolí to'] })];
    const [l] = spocitatLekce(vstup, new Map());
    const [po] = spocitatLekce(vstup, new Map([[l.id, { zapnuto: false, upraveno: true, text: 'Neříkej „nebolí to“.' }]]));
    expect(po).toMatchObject({ id: l.id, zapnuto: false, upraveno: true, text: 'Neříkej „nebolí to“.' });
  });
});

describe('FÁZE 10: modul učení', () => {
  function sestava() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-uceni-'));
    const stav = { aktivni: navsteva() as Navsteva | undefined, pripojeno: new Set<string>(), config: [] as { id: string; lekce: string }[] };
    const prepis: UlozenaUdalost[] = [{ typ: 'replika', kdo: 'dite', text: 'bojím se', id: 'r1', zarizeni: 'hugo-01', cas: '2026-11-29T09:01:00.000Z', prijato: '' } as unknown as UlozenaUdalost];
    const u = new Uceni({
      dataDir: dir, aktivni: () => stav.aktivni, aktivniVsechny: () => ({}), prepis: () => prepis, upozorneni: () => [] as Upozorneni[],
      idZarizeni: () => ['hugo-01', 'hugo-02'], spojeni: (id) => ({ pripojeno: stav.pripojeno.has(id) }) as SpojeniZarizeni,
      posliConfig: (id, z) => { stav.config.push({ id, ...z }); return true; }, apiKey: () => '',
    });
    return { u, stav, dir };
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
    const sch = t.u.schvalit(s.navrh, 'Jan Správce');
    expect(sch.schvaleno).toMatchObject({ cislo: 1, kdo: 'Jan Správce' });
    expect(t.stav.config).toEqual([{ id: 'hugo-01', lekce: s.navrh }]);
    t.stav.pripojeno.add('hugo-02');
    t.u.zmeneno();
    expect(t.stav.config.at(-1)).toEqual({ id: 'hugo-02', lekce: s.navrh });
    t.u.zmeneno();
    expect(t.stav.config).toHaveLength(2); // jen při připojení, ne při každé změně
    expect(fs.readFileSync(path.join(t.dir, 'hodnoceni.jsonl'), 'utf8')).not.toMatch(/Ema/);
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
