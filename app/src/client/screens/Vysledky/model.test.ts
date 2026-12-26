import { describe, expect, it } from 'vitest';
import type { VysledkyRadek } from '@shared/vysetreni';
import { bodyText, cestaSloupce, cislo, dataGrafu, dvaRadky, jeObdobi, MAX_SKUPINA, MIN_SKUPINA, rozdeleni, sirkaSkupiny, snizeni, zmenaText } from './model';

const radek = (navsteva: string, cas: string, pred: number | null, po: number | null): VysledkyRadek => ({
  navsteva, popisek: 'Ema, 6 let', vysetreni: 'odber', oddeleni: 'A', jazyk: 'cs', cas, pred, po, souhrn: null,
});

describe('texty čísel', () => {
  it('porovnává hodnocení u stejné návštěvy a rozliší nulu i obě chybějící hodnoty', () => {
    const data = [[4, 1], [1, 4], [0, 0], [1, 0], [null, 2], [3, null], [null, null]];
    expect(rozdeleni(data.map(([pred, po], i) => radek(String(i), '', pred, po))))
      .toEqual({ nizsi: 2, stejne: 1, vyssi: 1, neuplne: 3 });
    expect(snizeni({ snizeni_body: null, snizeni_procent: null }).nadpis).toBe('Změna strachu');
    expect(snizeni({ snizeni_body: 0, snizeni_procent: 1 }).doplnek).toContain('zaokrouhlení');
    expect(snizeni({ snizeni_body: 0.1, snizeni_procent: 0 }).doplnek).not.toContain('0 %');
  });

  it('píše česká desetinná čísla a skloňuje body', () => {
    expect(cislo(3.8)).toBe('3,8');
    expect(cislo(null)).toBe('—');
    expect([bodyText(1), bodyText(3), bodyText(5), bodyText(2.4)]).toEqual(['1 bod', '3 body', '5 bodů', '2,4 bodu']);
  });

  it('snížení, zvýšení, beze změny a bez dat se nepletou', () => {
    expect(snizeni({ snizeni_body: 2.4, snizeni_procent: 63 })).toMatchObject({ nadpis: 'Snížení strachu', hodnota: 'o 2,4 bodu', doplnek: expect.stringContaining('63 % méně') });
    expect(snizeni({ snizeni_body: -1, snizeni_procent: -25 })).toMatchObject({ nadpis: 'Zvýšení strachu', hodnota: 'o 1 bod', doplnek: expect.stringContaining('25 % více') });
    expect(snizeni({ snizeni_body: 0, snizeni_procent: 0 }).hodnota).toBe('beze změny');
    expect(snizeni({ snizeni_body: null, snizeni_procent: null }).hodnota).toBe('—');
    expect(snizeni({ snizeni_body: 1.5, snizeni_procent: null }).doplnek).not.toContain('%');
  });

  it('sloupec Změna', () => {
    expect([zmenaText(4, 1), zmenaText(1, 3), zmenaText(2, 2), zmenaText(4, null), zmenaText(null, 0)]).toEqual(['klesl o 3', 'stoupl o 2', 'beze změny', '—', '—']);
  });
});

describe('graf', () => {
  it('bere jen děti s nějakou hodnotou (i nulou) a řadí od nejstaršího', () => {
    const d = dataGrafu([radek('c', '2026-11-28T12:00:00Z', 4, 0), radek('x', '2026-11-28T11:00:00Z', null, null), radek('a', '2026-11-27T09:00:00Z', null, 0)]);
    expect(d.map((r) => r.navsteva)).toEqual(['a', 'c']);
  });

  it('popisek rozdělí na dva řádky a dlouhé jméno zkrátí', () => {
    expect(dvaRadky('Ema, 6 let', 12)).toEqual(['Ema', '6 let']);
    expect(dvaRadky('Dítě 28.11. 10:42', 14)).toEqual(['Dítě', '28.11. 10:42']);
    expect(dvaRadky('Bartoloměj Maxmilián, 10 let', 12)).toEqual(['Bartoloměj…', '10 let']);
    expect(dvaRadky('Ema', 12)).toEqual(['Ema', '']);
  });

  it('šířka skupiny má meze a sloupec nulové výšky nevyrobí neplatnou cestu', () => {
    expect(sirkaSkupiny(1000, 2)).toBe(MAX_SKUPINA);
    expect(sirkaSkupiny(500, 40)).toBe(MIN_SKUPINA);
    expect(sirkaSkupiny(600, 5)).toBe(120);
    expect(cestaSloupce(0, 10, 22, 2)).toContain('V12');
    expect(cestaSloupce(0, 10, 22, 0)).not.toContain('NaN');
  });

  it('pozná platné období z adresy', () => {
    expect(jeObdobi('mesic')).toBe(true);
    expect(jeObdobi('rok')).toBe(false);
    expect(jeObdobi(null)).toBe(false);
  });
});
