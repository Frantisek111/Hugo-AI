import { describe, expect, it } from 'vitest';
import { PROFIL_MAX } from '../../shared/iris.js';
import { filtrDeti, frazeZTextu, profilSablonou, urcitRod, vekZ, VEK_DITE_MAX, type Podklady } from './profil.js';

describe('seznam dětí z IRIS', () => {
  it('filtrDeti: FHIR birthdate jen pro děti do 18 let včetně, dospělí ne', () => {
    const dnes = new Date('2026-11-29T10:00:00Z');
    expect(filtrDeti(dnes)).toBe('gt2007-11-29');
    const hranice = filtrDeti(dnes).slice(2);
    const projde = (narozeni: string) => narozeni > hranice;
    expect(projde('2007-11-30')).toBe(true);
    expect(vekZ('2007-11-30', dnes)).toBe(VEK_DITE_MAX);
    expect(projde('2007-11-29')).toBe(false);
    expect(vekZ('2007-11-29', dnes)).toBe(VEK_DITE_MAX + 1);
    expect(projde('1954-06-13')).toBe(false);
    expect(projde('2021-08-29')).toBe(true);
  });
});

const zaklad = (z: Partial<Podklady> = {}): Podklady => ({
  pacient: { id: 'P1', jmeno: 'Tomáš', vek: 6, narozeni: null, jazyk: 'cs', vracejici: true },
  vysetreni: 'odber', doprovod: 'maminka',
  poznamky: ['Stydlivý, nenaléhat, nechat ho mluvit, až bude chtít. Miluje dinosaury a hasičská auta. Nemluvit o krvi, říkat „malé píchnutí“.'],
  navstevy: [{
    encounter: 'E1', datum: '2026-10-14T10:00:00Z', vysetreni: 'odber', strach_pred: 5, strach_po: 2,
    souhrn: '1. Dítě: Tomáš, 6 let.\n2. Strach a co pomohlo: před 5, po 2; nejvíc pomohla pohádka o hasičích a počítání do deseti.\n3. Pozor: bojí se jehly.',
  }],
  historie: [],
  podobne: [
    { text: '4 let, odběr krve, strach 5→3: Plakal, pomohlo až pohádkové vyprávění o drakovi a maminka za ruku.', patient: 'anon-4', druh: 'co_pomohlo', vysetreni: 'odber', skore: 0.8 },
    { text: '7 let, odběr krve, strach 4→1: Pomohla hádanka o zvířátkách a to, že se mohl dívat na druhou stranu.', patient: 'anon-2', druh: 'co_pomohlo', vysetreni: 'odber', skore: 0.7 },
  ],
  zdroje: [], rod: 'm', nefungovalo: ['dlouhé vysvětlování'], ...z,
});

describe('FÁZE 10: Profil pro Huga', () => {
  it('rod: FHIR gender, jinak z českého jména; nejasná jména a zdrobněliny správně', () => {
    expect(urcitRod('female', 'Tomáš')).toBe('f');
    expect(urcitRod(undefined, 'Tomáš')).toBe('m');
    expect(urcitRod(undefined, 'Ema')).toBe('f');
    expect(urcitRod(undefined, 'Lucie')).toBe('f');
    expect(urcitRod(undefined, 'Kuba')).toBe('m');
    expect(urcitRod(undefined, 'Nikola')).toBeNull();
    expect(urcitRod(undefined, 'Saša')).toBeNull();
  });

  it('Tomáš: „bál se“, „s ním“, nikdy lomítko; Ema: „bála se“, „s ní“; neznámý rod neutrálně', () => {
    const t = profilSablonou(zaklad());
    expect(t).toContain('Minule (říjen) se bál na 5/5, po vyšetření 2/5.');
    expect(t).toContain('je s ním maminka');
    expect(t).not.toMatch(/\p{L}\/\p{L}/u);
    const e = profilSablonou(zaklad({ pacient: { ...zaklad().pacient, jmeno: 'Ema' }, rod: 'f' }));
    expect(e).toContain('se bála na 5/5');
    expect(e).toContain('je s ní maminka');
    const n = profilSablonou(zaklad({ pacient: { ...zaklad().pacient, jmeno: 'Nikola' }, rod: null }));
    expect(n).toContain('byl strach před vyšetřením 5/5');
    expect(n).not.toMatch(/\p{L}\/\p{L}/u);
  });

  it('každý údaj jednou: strach před/po jen v jedné větě, co pomohlo bez čísel', () => {
    const t = profilSablonou(zaklad());
    expect(t.match(/5\/5/g)).toHaveLength(1);
    expect(t).not.toMatch(/před 5, po 2/);
    expect(t).toContain('Minule pomohly pohádka o hasičích a počítání do deseti.');
  });

  it('pomůcky pocházejí z pevného seznamu, bez doporučení z cizích souhrnů', () => {
    const t = profilSablonou(zaklad());
    expect(t).toBe(profilSablonou(zaklad({ podobne: [] })));
    expect(t).not.toMatch(/Podobným dětem|Plakal|drakovi|hádanka o zvířátkách/);
    expect(t).toContain('Nabídni dítěti krátkou pohádku.');
    expect(frazeZTextu('Pomohla tableta nebo léčba.')).toEqual([]);
    expect(frazeZTextu('Nepomohla písnička.')).toEqual([]);
    expect(frazeZTextu('Bál se jehly. Pomohlo foukání do dlaně a počítání do pěti s medvídkem.')).toEqual(['foukání do dlaně', 'počítání do pěti s medvídkem']);
  });

  it('řadí dnešní vyšetření před vlastní historii a pomůcky, dodržuje limit', () => {
    const t = profilSablonou(zaklad());
    const i = (s: string) => t.indexOf(s);
    expect(i('Jmenuje se Tomáš')).toBe(0);
    expect(i('Dnes odběr krve')).toBeLessThan(i('Minule (říjen)'));
    expect(i('Minule (říjen)')).toBeLessThan(i('Minule pomohly'));
    expect(i('Minule pomohly')).toBeLessThan(i('Mluv tiše'));
    expect(i('Mluv tiše')).toBeLessThan(i('Miluje dinosaury'));
    expect(i('Miluje dinosaury')).toBeLessThan(i('Vysvětluj krátce.'));
    expect(i('Vysvětluj krátce.')).toBeLessThan(i('Nabídni dítěti'));
    expect(t.length).toBeLessThanOrEqual(PROFIL_MAX);
  });
});
