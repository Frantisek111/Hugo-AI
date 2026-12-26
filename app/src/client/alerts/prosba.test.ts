import { describe, expect, it } from 'vitest';
import type { Upozorneni } from '@shared/udalosti';
import { aktivniProsby, cekajiciPrivolani, hladinaZvuku, jeMekkaProsba, popisMedvidka, probihajiciPrivolani } from './privolani';
import { textUpozorneni } from './text';
import { stitekChyby } from '../components/ChybaMedvidka';
import { hodnoceniOdpovedi } from '../screens/Detail/Rozhovory/ConversationPanel';

const u = (z: Partial<Upozorneni>): Upozorneni => ({
  id: z.id ?? 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: '2026-11-28T10:00:00.000Z',
  uroven: 'info', popis: 'p', citace: 'je mi zima', zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false, ...z,
});

it('zápůjčka zachová hlasitý alarm a nesmí ukázat místo ani dítě z další návštěvy', () => {
  const doma = u({ domov: true, uroven: 'nalehave', kratce: 'Starší text' });
  const dite = { CHILD_NAME: 'Ema', CHILD_AGE: '7' };
  expect(popisMedvidka(doma, dite)).toBe('Medvídek Bruno');
  expect(textUpozorneni(doma)).toBe('Naléhavé upozornění z domova');
  expect(popisMedvidka({ ...doma, domov: undefined }, dite)).toBe('Medvídek Bruno (pokoj 12, Ema, 7 let)');
  for (const zamceno of [true, false]) {
    expect(hladinaZvuku(cekajiciPrivolani([doma], zamceno))).toBe('nalehave');
    expect(hladinaZvuku(cekajiciPrivolani([{ ...doma, eskalovano: true }], zamceno))).toBe('eskalace');
    expect(probihajiciPrivolani([{ ...doma, stav: 'jde' }], zamceno)).toHaveLength(1);
    expect(hladinaZvuku(cekajiciPrivolani([{ ...doma, stav: 'jde' }], zamceno))).toBeNull();
  }
});

describe('FÁZE 6: prosba dítěte', () => {
  const prosba = u({ id: 'p', prosba: true, vzkaz: 'Je mu zima, chce deku' });
  const volani = u({ id: 'v', uroven: 'dulezite' });

  it('měkká prosba není přivolání: vlastní karta a tichý zvuk; přivolání má přednost', () => {
    expect(jeMekkaProsba(prosba)).toBe(true);
    expect(cekajiciPrivolani([prosba])).toEqual([]);
    expect(aktivniProsby([prosba]).map((x) => x.id)).toEqual(['p']);
    expect(hladinaZvuku(cekajiciPrivolani([prosba]), 1)).toBe('prosba');
    expect(hladinaZvuku(cekajiciPrivolani([prosba, volani]), 1)).toBe('normalni');
    expect(hladinaZvuku([], 0)).toBeNull();
  });

  it('naléhavá, eskalovaná nebo na zamčené obrazovce = obyčejné přivolání', () => {
    expect(cekajiciPrivolani([{ ...prosba, uroven: 'nalehave' }])).toHaveLength(1);
    expect(cekajiciPrivolani([{ ...prosba, eskalovano: true }])).toHaveLength(1);
    expect(cekajiciPrivolani([prosba], true)).toHaveLength(1);
    expect(aktivniProsby([prosba], true)).toEqual([]);
  });

  it('vyřizovaná prosba zůstane jako šedá karta, ne jako pruh „Jde“; vyřešená zmizí', () => {
    const jde = { ...prosba, stav: 'jde' as const, jde_kdo: 'Novotná' };
    expect(aktivniProsby([jde, prosba]).map((x) => x.stav)).toEqual(['nove', 'jde']);
    expect(probihajiciPrivolani([jde])).toEqual([]);
    expect(aktivniProsby([{ ...prosba, stav: 'vyreseno' }])).toEqual([]);
  });
});

describe('FÁZE 6: chyba medvídka a odezva', () => {
  const t0 = Date.parse('2026-11-28T10:00:00.000Z');
  it('štítek chyby: stt/llm, jen minutu', () => {
    expect(stitekChyby({ faze: 'stt', cas: '2026-11-28T10:00:00.000Z' }, t0 + 30_000)).toBe('Rozpoznávání řeči má potíže');
    expect(stitekChyby({ faze: 'llm', cas: '2026-11-28T10:00:00.000Z' }, t0 + 30_000)).toBe('AI neodpovídá');
    expect(stitekChyby({ faze: 'llm', cas: '2026-11-28T10:00:00.000Z' }, t0 + 61_000)).toBeNull();
    expect(stitekChyby({ faze: 'tts', cas: '2026-11-28T10:00:00.000Z' }, t0)).toBeNull();
    expect(stitekChyby(null, t0)).toBeNull();
  });
  it('odpověď: zelená < 2 s, oranžová < 4 s, jinak červená', () => {
    expect(hodnoceniOdpovedi(1999).tone).toBe('ok');
    expect(hodnoceniOdpovedi(2000).tone).toBe('warn');
    expect(hodnoceniOdpovedi(3999).tone).toBe('warn');
    expect(hodnoceniOdpovedi(4000).tone).toBe('danger');
  });
});

describe('FÁZE 8: kdy notifikovat', () => {
  const z = (x: Partial<Upozorneni>) => ({ volat: false, uroven: 'info' as const, prosba: false, potlaceno: false, ...x });
  it('jen přivolání, prosba, důležité nebo naléhavé; info a tichý duplikát ne', async () => {
    const { maNotifikovat, jenVSeznamu } = await import('./privolani');
    expect(maNotifikovat(z({}))).toBe(false);
    expect(jenVSeznamu(z({}))).toBe(true);
    expect(maNotifikovat(z({ volat: true }))).toBe(true);
    expect(maNotifikovat(z({ prosba: true }))).toBe(true);
    expect(maNotifikovat(z({ uroven: 'dulezite' }))).toBe(true);
    expect(maNotifikovat(z({ uroven: 'nalehave' }))).toBe(true);
    expect(maNotifikovat(z({ uroven: 'dulezite', potlaceno: true }))).toBe(false);
  });
});
