import { describe, expect, it } from 'vitest';
import { PROFIL_MAX } from '../../shared/iris.js';
import type { Zdroj } from './fhir.js';
import { filtrDeti, frazeZTextu, lzeNabidnoutPacienta, pacientZFhir, profilSablonou, urcitRod, vekZ, VEK_DITE_MAX, type Podklady } from './profil.js';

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

const dnes = new Date('2026-03-16T12:00:00Z');
const dite: Zdroj = {
  resourceType: 'Patient', id: 'P.1-2', birthDate: '2021-03-16', name: [{ given: ['Ema'] }],
};

describe('Ověření data a věku v Praze', () => {
  it.each([
    undefined, '', '2020', '2020-03', '2021-2-03', '0000-01-01', '2021-00-01', '2020-02-30', '2021-02-29',
    '1900-02-29', '2021-04-31', '2022-01-00', '2020-12-01T12:00:00Z', '2026-03-17', ' 2020-01-02',
  ])('odmítne neúplné, neplatné nebo budoucí narození %s', (birthDate) => {
    const p = { ...dite, birthDate };
    expect(vekZ(birthDate, dnes)).toBeNull();
    expect(lzeNabidnoutPacienta(p, dnes)).toBe(false);
    expect(pacientZFhir(p, {}, dnes)).toMatchObject({ vek: null, narozeni: null });
  });

  it.each([
    ['2007-01-02', '2026-01-01T23:00:00Z'],
    ['2007-07-08', '2026-07-07T22:00:00Z'],
    ['2008-02-29', '2027-02-28T23:00:00Z'],
  ])('devatenácté narozeniny dítěte narozeného %s začnou o pražské půlnoci', (birthDate, iso) => {
    const pulnoc = new Date(iso);
    const pred = new Date(pulnoc.getTime() - 1);
    expect(vekZ(birthDate, pred)).toBe(18);
    expect(lzeNabidnoutPacienta({ ...dite, birthDate }, pred)).toBe(true);
    expect(vekZ(birthDate, pulnoc)).toBe(19);
    expect(lzeNabidnoutPacienta({ ...dite, birthDate }, pulnoc)).toBe(false);
    expect(birthDate > filtrDeti(pred).slice(2)).toBe(true);
    expect(birthDate > filtrDeti(pulnoc).slice(2)).toBe(false);
  });

  it('29. února zachová děti narozené 1. března i dnešní novorozence', () => {
    const dnes = new Date('2024-02-28T23:00:00Z');
    expect(filtrDeti(dnes)).toBe('gt2005-02-28');
    expect(vekZ('2005-03-01', dnes)).toBe(18);
    expect(vekZ('2008-02-29', dnes)).toBe(16);
    expect(vekZ('2024-02-29', dnes)).toBe(0);
    expect(lzeNabidnoutPacienta({ ...dite, birthDate: '2024-02-29' }, dnes)).toBe(true);
  });
});

describe('Údaje dítěte pro výběr v nemocnici', () => {
  it('vyžaduje platný identifikátor živého dítěte a aktivní záznam', () => {
    expect(lzeNabidnoutPacienta(dite, dnes)).toBe(true);
    expect(lzeNabidnoutPacienta({ ...dite, active: true, deceasedBoolean: false }, dnes)).toBe(true);
    for (const zmena of [
      ...[undefined, '', '.', '..', 'a/b', 'id?jmeno', 'a'.repeat(65)].map((id) => ({ id })),
      { resourceType: 'RelatedPerson' }, { active: false }, { active: null }, { active: 'true' },
      { deceasedBoolean: true }, { deceasedBoolean: 'false' }, { deceasedDateTime: '2024-10-10' },
      { deceasedDateTime: 'chyba', deceasedBoolean: false }, { deceasedDateTime: null }, { birthDate: 2020 },
    ]) expect(lzeNabidnoutPacienta({ ...dite, ...zmena }, dnes)).toBe(false);
  });

  it.each(['Štěpán', 'Tereza', 'Мар’яна', 'Nguyễn', 'Zoë', "D'Arcy", 'Anna-Marie', '李', 'A'.repeat(40)])(
    'zachová křestní jméno %s a nepřevezme další části', (jmeno) => {
      const p = { ...dite, name: [
        { use: 'old', given: ['Staré'] }, { use: 'maiden', given: ['Dřívější'] },
        { use: 'usual', given: [jmeno.normalize('NFD'), 'Druhé'], family: 'Rodina', text: 'Poznámka' },
        { use: 'official', given: [jmeno] },
      ] };
      expect(lzeNabidnoutPacienta(p, dnes)).toBe(true);
      expect(pacientZFhir(p, {}, dnes).jmeno).toBe(jmeno);
    },
  );

  it('nevezme příjmení, celé jméno, neplatnou podobu ani jedno z různých aktuálních jmen', () => {
    const spor = [{ use: 'official', given: ['Marie'] }, { use: 'usual', given: ['Anna'] }];
    for (const name of [
      undefined, [], {}, [null], [{ text: 'Marie', family: 'Marie' }], [{ given: 'Marie' }], [{ given: [null, 'Marie'] }],
      ...['old', 'maiden', 'temp', 'anonymous', 'nickname', 'neznámé'].map((use) => [{ use, given: ['Marie'] }]),
      ...['', 'Dítě', 'A'.repeat(41), 'Anna Marie', 'Eva 9', 'J.', '-Ema', 'Tereza-', 'A--B', 'E\u200bma', 'E\nma']
        .map((x) => [{ given: [x], text: 'Náhradní text' }]),
      spor, [...spor].reverse(),
    ]) {
      const p = { ...dite, name };
      expect(lzeNabidnoutPacienta(p, dnes)).toBe(false);
      expect(pacientZFhir(p, {}, dnes).jmeno).toBe('Dítě');
    }
  });

  it('obě meze platnosti zahrnují uvedený den nebo okamžik, budoucí a starší jména se přeskočí', () => {
    const jmeno = (period: unknown) => ({ given: ['Anna'], period });
    for (const period of [
      { end: '2026-03-15' }, { start: '2026-03-17' }, { end: '2025' }, { start: '2026-04' },
      { end: '2026-03-16T12:59:59+01:00' }, { start: '2026-03-16T12:00:00.001Z' },
      { end: '2026-02-31' }, { start: '2026-02-30T00:00:00Z' }, { end: '2026-03-16T12:00:00' },
      { start: 'chyba' }, null, {},
    ]) {
      expect(lzeNabidnoutPacienta({ ...dite, name: [jmeno(period)] }, dnes)).toBe(false);
      expect(pacientZFhir({ ...dite, name: [jmeno(period), { given: ['Ema'] }] }, {}, dnes).jmeno).toBe('Ema');
    }
    for (const period of [
      { start: '2026-03-16', end: '2026-03-16' }, { start: '2026', end: '2026-03' },
      { start: '2026-03-16T12:00:00Z', end: '2026-03-16T13:00:00+01:00' },
    ]) expect(lzeNabidnoutPacienta({ ...dite, name: [jmeno(period)] }, dnes)).toBe(true);
  });

  it('zachová rozhraní seznamu a předá jen rozpoznané údaje', () => {
    const p = {
      ...dite, name: [{ given: ['Ema'], family: 'Příjmení', text: 'Výsledek 42' }], text: 'Výsledek 42',
      communication: [{ language: { coding: [{ code: 'uk-UA' }], text: 'Výsledek 42' } }],
    };
    expect(pacientZFhir(p, { vysetreni: 'ekg', doprovod: 'babička', vracejici: true }, dnes)).toEqual({
      id: 'P.1-2', jmeno: 'Ema', vek: 5, narozeni: '2021-03-16', jazyk: 'uk', vysetreni_dnes: 'ekg', doprovod: 'babička', vracejici: true,
    });
    const vadny = { ...p, communication: [{ language: { coding: [{ code: 'cs výsledek' }] } }] };
    expect(pacientZFhir(vadny, { vysetreni: 'Výsledek 42', doprovod: 'Výsledek 42' }, dnes)).toEqual({
      id: 'P.1-2', jmeno: 'Ema', vek: 5, narozeni: '2021-03-16', jazyk: '', vracejici: false,
    });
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
