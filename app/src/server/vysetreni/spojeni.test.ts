/** Příjem faze / strach / souhrn / překladů od falešného medvídka přes skutečný WebSocket. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { START } from '../events/testovaci-jadro.js';
import { az, testovaciSpojeni, zavritVse, type TestovaciSpojeni } from '../link/testovaci-medvidek.js';

afterEach(async () => { await zavritVse(); vi.restoreAllMocks(); });

const TS = Math.floor(START / 1000);
const aktivni = (t: TestovaciSpojeni) => t.f2.navstevy.aktivni('hugo-01');
const vydat = (t: TestovaciSpojeni, navic: Record<string, string> = {}) => t.f2.navstevy.vydat({
  zarizeni: 'hugo-01', nazev_zarizeni: 'Medvídek Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Ema', dite_vek: '6', ...navic,
});

describe('vyšetření od medvídka', () => {
  it('faze, strach a souhrn se uloží do návštěvy a jsou ve snapshotu; do přepisu nepatří', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    vydat(t);
    const zmeny = t.zmeny.pocet;
    m.posli({ typ: 'faze', faze: 'priprava', ts: TS });
    m.posli({ typ: 'strach', hodnota: 4, kdy: 'pred', faze: 'priprava', ts: TS });
    m.posli({ typ: 'faze', faze: 'vpich', ts: TS + 1 });
    m.posli({ typ: 'strach', hodnota: 3, kdy: 'behem', ts: TS + 1 });
    m.posli({ typ: 'faze', faze: 'hotovo', ts: TS + 2 });
    m.posli({ typ: 'strach', hodnota: 1, kdy: 'po', ts: TS + 2 });
    m.posli({ typ: 'souhrn', text: '1. Dítě: Ema\n2. Pomohlo dýchání\n3. Pozor: jehly', strach_pred: 4, strach_po: 1, ts: TS + 2 });
    await az(() => !!aktivni(t)?.souhrn, 'souhrn uložen');
    expect(aktivni(t)).toMatchObject({
      dite_jmeno: 'Ema', faze_aktualni: 'hotovo', strach: { pred: 4, po: 1, behem: [{ hodnota: 3, cas: new Date(START + 1000).toISOString() }] },
      souhrn: { text: '1. Dítě: Ema\n2. Pomohlo dýchání\n3. Pozor: jehly', cas: new Date(START + 2000).toISOString() },
    });
    expect(aktivni(t)!.casova_osa).toEqual([
      { krok: 'priprava', cas: new Date(START).toISOString() }, { krok: 'vpich', cas: new Date(START + 1000).toISOString() },
      { krok: 'hotovo', cas: new Date(START + 2000).toISOString() },
    ]);
    expect(t.f2.hooks.snapshot().navstevy).toEqual({ 'hugo-01': aktivni(t) });
    expect(t.hacky.snapshot().navstevy).toEqual({ 'hugo-01': aktivni(t) });
    expect(t.zmeny.pocet).toBeGreaterThan(zmeny);
    expect(t.f2.prepisy.nacti('hugo-01')).toEqual([]);
  });

  it('nevydaný medvídek: návštěva bez vydání s vyšetřením a jazykem zařízení', async () => {
    const t = await testovaciSpojeni();
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, PROCEDURE: 'ekg', jazyk: 'sk' });
    const { m } = await t.sparovany();
    m.posli({ typ: 'faze', faze: 'nalepky', ts: TS });
    await az(() => !!aktivni(t));
    expect(aktivni(t)).toMatchObject({ dite_jmeno: '', vysetreni: 'ekg', jazyk: 'sk', oddeleni: 'Odběry', faze_aktualni: 'nalepky' });
  });

  it('neplatné hodnoty nic neuloží a spojení drží; bez ts platí čas přijetí; dlouhý souhrn se zkrátí', async () => {
    const t = await testovaciSpojeni();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { m } = await t.sparovany();
    vydat(t);
    m.posli({ typ: 'faze', faze: 'neznamy', ts: TS });
    m.posli({ typ: 'strach', hodnota: 9, kdy: 'pred', ts: TS });
    m.posli({ typ: 'strach', hodnota: 2, kdy: 'nekdy', ts: TS });
    m.posli({ typ: 'souhrn', text: 'x'.repeat(5000) });
    await az(() => !!aktivni(t)?.souhrn);
    expect(aktivni(t)).toMatchObject({ faze_aktualni: null, casova_osa: [], strach: { pred: null, po: null, behem: [] } });
    expect(aktivni(t)!.souhrn).toEqual({ text: 'x'.repeat(2000), cas: new Date(START).toISOString() });
    expect(t.spravce.pripojeno('hugo-01')).toBe(true);
  });

  it('hodiny medvídka pozadu: časy kroků se srovnají podle stavu', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    vydat(t);
    m.posli({ typ: 'stav', stav: 'klid', ts: TS - 40 });
    m.posli({ typ: 'faze', faze: 'priprava', ts: TS - 40 });
    await az(() => aktivni(t)?.faze_aktualni === 'priprava');
    expect(aktivni(t)!.casova_osa[0].cas).toBe(new Date(START).toISOString());
  });

  it('bez vyšetření se nepřijme krok z průvodce, fáze ani pravidelného stavu', async () => {
    const t = await testovaciSpojeni();
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, PROCEDURE: '' });
    const { m } = await t.sparovany();
    vydat(t, { vysetreni: '' });
    m.posli({ typ: 'faze', faze: 'hotovo', ts: TS });
    m.posli({ typ: 'pruvodce', krok: 'vpich', jak: 'zkouska', ts: TS });
    m.posli({ typ: 'stav', stav: 'mluví', faze: 'vpich', ts: TS });
    await az(() => t.hacky.snapshot().spojeni!['hugo-01'].stav === 'mluví');
    expect(t.hacky.snapshot().spojeni!['hugo-01'].faze).toBeNull();
    expect(aktivni(t)).toMatchObject({ vysetreni: '', stav: 'probiha', faze_aktualni: null, casova_osa: [] });
    expect(aktivni(t)?.priprava ?? []).toEqual([]);
  });

  it('u EKG nepřijme přípravu k jinému výkonu ani při stejném názvu kroku', async () => {
    const t = await testovaciSpojeni();
    t.zarizeni.set('hugo-01', { ...t.zarizeni.get('hugo-01')!, PROCEDURE: 'ekg' });
    const { m } = await t.sparovany();
    vydat(t, { vysetreni: 'ekg' });
    m.posli({ typ: 'pruvodce', krok: 'priprava', jak: 'zkouska', vysetreni: 'odber', ts: TS });
    m.posli({ typ: 'pruvodce', krok: 'vpich', jak: 'zkouska', ts: TS });
    m.posli({ typ: 'pruvodce', krok: 'nalepky', jak: 'zkouska', vysetreni: 'ekg', ts: TS });
    await az(() => !!aktivni(t)?.priprava?.some((p) => p.krok === 'nalepky'));
    expect(aktivni(t)?.priprava?.map((p) => p.krok)).toEqual(['nalepky']);
  });

  it('stav nese krok, jazyk, dýchání a strach do spojení; faze je ve spojení hned', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    const spojeni = () => t.hacky.snapshot().spojeni!['hugo-01'];
    m.posli({ typ: 'stav', stav: 'mluví', faze: 'vpich', jazyk: 'uk', dychani: true, strach_pred: 4, ts: TS });
    await az(() => spojeni().faze === 'vpich');
    expect(spojeni()).toMatchObject({ faze: 'vpich', jazyk: 'uk', dychani: true, strach_pred: 4, strach_po: null });
    m.posli({ typ: 'faze', faze: 'hotovo', ts: TS });
    await az(() => spojeni().faze === 'hotovo');
    m.posli({ typ: 'stav', stav: 'klid', ts: TS });
    await az(() => spojeni().stav === 'klid');
    expect(spojeni()).toMatchObject({ faze: null, jazyk: null, dychani: false, strach_pred: null, strach_po: null });
  });

  it('překlady a zpráva sestry zůstanou u replik v přepisu', async () => {
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    m.posli({ typ: 'replika', kdo: 'dite', text: 'Мені страшно.', ts: TS });
    m.posli({ typ: 'replika', kdo: 'hugo', text: 'Я тут з тобою.', preklad: 'Jsem tady s tebou.', preklad_dite: 'Bojím se.', ts: TS + 1 });
    m.posli({ typ: 'replika', kdo: 'sestra', text: 'Za chvilku přijdu.', ts: TS + 2 });
    m.posli({ typ: 'replika', kdo: 'hugo', text: 'a', preklad: 'p'.repeat(4500), ts: TS + 3 });
    await az(() => t.f2.prepisy.nacti('hugo-01').length === 4, 'čtyři repliky');
    await t.f2.dokoncit();
    const p = t.f2.prepisy.nacti('hugo-01') as any[];
    expect(p[1]).toMatchObject({ kdo: 'hugo', preklad: 'Jsem tady s tebou.', preklad_dite: 'Bojím se.' });
    expect(p[2]).toMatchObject({ kdo: 'sestra', text: 'Za chvilku přijdu.' });
    expect(p[3].preklad).toHaveLength(2000);
    expect(p[0]).not.toHaveProperty('preklad');
  });

  it('do konzole nejde text souhrnu ani když zápis návštěvy selže', async () => {
    const vypisy: unknown[] = [];
    for (const k of ['log', 'warn', 'error'] as const) vi.spyOn(console, k).mockImplementation((...a) => { vypisy.push(...a); });
    const t = await testovaciSpojeni();
    const { m } = await t.sparovany();
    vi.spyOn(t.f2.navstevy, 'souhrn').mockImplementation(() => { throw new Error('tajny souhrn'); });
    m.posli({ typ: 'souhrn', text: 'tajny souhrn', ts: TS });
    await az(() => vypisy.map(String).join().includes('nepodařilo'));
    expect(vypisy.map(String).join('\n')).not.toContain('tajny souhrn');
  });
});
