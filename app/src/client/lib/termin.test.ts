import { describe, expect, it, vi } from 'vitest';
import { datumOddeleni, moznostiTerminu, okamzikNavstevy, popisTerminu } from './termin';

describe('Termín na hodinách českého oddělení', () => {
  it('ponechá obě pole prázdná, ale při zadání jednoho označí druhé', () => {
    expect(moznostiTerminu('  ', '\t')).toEqual({ typ: 'bez' });
    expect(moznostiTerminu(' ', '930')).toMatchObject({ typ: 'chyba', pole: 'datum' });
    expect(moznostiTerminu('2. 4. 2026', ' ')).toMatchObject({ typ: 'chyba', pole: 'cas' });
  });

  it.each([
    [' 3. 4. 2026 ', ' 9:05 ', '2026-04-03T07:05:00.000Z'],
    ['3.4.2026', '905', '2026-04-03T07:05:00.000Z'],
    ['03042026', '0905', '2026-04-03T07:05:00.000Z'],
    ['29.\u00a02.\u00a02028', '0:00', '2028-02-28T23:00:00.000Z'],
    ['01012027', '000', '2026-12-31T23:00:00.000Z'],
    ['29.3.2026', '0159', '2026-03-29T00:59:00.000Z'],
    ['29032026', '03:00', '2026-03-29T01:00:00.000Z'],
    ['25.10.2026', '03:00', '2026-10-25T02:00:00.000Z'],
  ])('převede %s %s na jednoznačný okamžik', (datum, cas, iso) => {
    expect(moznostiTerminu(datum, cas)).toEqual({ typ: 'jeden', iso });
  });

  it.each(['31.4.2026', '29.2.2026', '29022100', '00.1.2026', '01002026', '1.1.0000', '1.1.26', '010126', '1.1.', '2026-03-03'])(
    'nepřesune chybné datum %s do jiného dne nebo století', (datum) => {
      expect(moznostiTerminu(datum, '12:00')).toMatchObject({ typ: 'chyba', pole: 'datum' });
    },
  );

  it.each(['24:00', '12:60', '9:5', '2500', '12', '1:234', '09:30:00', '9.30', '-100'])('odmítne čas %s', (cas) => {
    expect(moznostiTerminu('1. 1. 2026', cas)).toMatchObject({ typ: 'chyba', pole: 'cas' });
  });

  it.each(['2:00', '230', '0259'])('neposune neexistující jarní čas %s o hodinu', (cas) => {
    expect(moznostiTerminu('29032026', cas)).toEqual({
      typ: 'chyba', pole: 'cas', zprava: expect.stringContaining('letní čas neexistuje'),
    });
  });

  it('na podzim vrátí obě možnosti bez předvolby', () => {
    expect(moznostiTerminu('25. 10. 2026', '02:30')).toEqual({
      typ: 'dva', prvni: '2026-10-25T00:30:00.000Z', druhy: '2026-10-25T01:30:00.000Z',
    });
  });

  it.each([
    ['2026-03-28T23:30:00Z', '29. 3. 2026', '30. 3. 2026'],
    ['2026-03-29T21:59:59Z', '29. 3. 2026', '30. 3. 2026'],
    ['2026-03-29T22:00:00Z', '30. 3. 2026', '31. 3. 2026'],
    ['2026-10-24T22:30:00Z', '25. 10. 2026', '26. 10. 2026'],
    ['2026-12-31T23:30:00Z', '1. 1. 2027', '2. 1. 2027'],
  ])('nabídne Dnes a Zítra podle Prahy pro %s', (iso, dnes, zitra) => {
    expect(datumOddeleni(Date.parse(iso))).toBe(dnes);
    expect(datumOddeleni(Date.parse(iso), 1)).toBe(zitra);
  });

  it('přijímá uložené okamžiky s posunem, ne neplatný den nebo čas bez pásma', () => {
    expect(okamzikNavstevy('2026-10-24T20:30:00-04:00')).toBe(Date.parse('2026-10-25T00:30:00Z'));
    for (const iso of ['2026-02-30T09:00:00Z', '2026-03-29T24:00:00Z', '2026-10-25T02:30:00', '2026-03-29']) {
      expect(okamzikNavstevy(iso)).toBeNull();
    }
    expect(datumOddeleni(NaN)).toBe('');
  });

  it('při nedostupnosti pražského pásma nepoužije čas přístroje', () => {
    const format = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => { throw new RangeError(); });
    try {
      expect(moznostiTerminu('1.1.2026', '930')).toMatchObject({ typ: 'chyba', pole: 'cas' });
      expect(datumOddeleni(0)).toBe('');
      expect(popisTerminu('2026-01-01T08:30:00Z', 0)).toBeNull();
    } finally {
      format.mockRestore();
    }
  });
});
