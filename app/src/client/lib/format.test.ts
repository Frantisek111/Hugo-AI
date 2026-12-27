import { describe, expect, it, vi } from 'vitest';
import { datumCas, datumCasKratce, datumHistorie, denKlic, dlouheDatum, jenCas } from './format';

describe('Časy událostí na oddělení', () => {
  const leto = '2026-07-14T22:04:09Z';

  it('přesune přes půlnoc současně čas, popisek a klíč dne', () => {
    for (const iso of [leto, '2026-07-14T18:04:09.250-04:00', '2026-07-15T00:04:09+02:00']) {
      expect(jenCas(iso)).toBe('00:04:09');
      expect(datumCas(iso)).toBe('15. 7. 2026 00:04:09');
      expect(datumCasKratce(iso)).toBe('15. 7. 2026 00:04');
      expect(denKlic(iso)).toBe('2026-07-15');
      expect(dlouheDatum(iso)).toMatch(/^středa\s+15\.\s+července\s+2026$/);
      expect(datumHistorie(iso)).toBe('15. 7. 2026');
    }
    expect(denKlic('2026-07-14T21:59:59Z')).toBe('2026-07-14');
  });

  it('použije zimní posun i oba výskyty opakované hodiny', () => {
    expect(datumCas('2027-01-14T23:38:24.000Z')).toBe('15. 1. 2027 00:38:24');
    expect(jenCas('2026-10-25T00:30:00Z')).toBe('02:30:00');
    expect(jenCas('2026-10-25T01:30:00Z')).toBe('02:30:00');
  });

  it('nemění zapsaný místní čas ani den a nedoplňuje čas k samotnému datu', () => {
    expect(datumCas('2026-07-14T22:04:09')).toBe('14. 7. 2026 22:04:09');
    expect(jenCas('2026-07-14T08:05')).toBe('08:05:00');
    expect(denKlic('2026-07-14')).toBe('2026-07-14');
    expect(jenCas('2026-07-14')).toBe('');
    expect(datumCas('2026-07-14')).toBe('14. 7. 2026');
    expect(datumCasKratce('2024-02-29')).toBe('29. 2. 2024');
  });

  it('zachová přesnost data ze staršího záznamu FHIR', () => {
    expect(datumHistorie('2026')).toBe('2026');
    expect(datumHistorie('2026-07')).toBe('7/2026');
    expect(datumHistorie('2026-07-14')).toBe('14. 7. 2026');
    expect(datumHistorie('2026-13')).toBe('');
    expect(datumHistorie('0000')).toBe('');
    expect(denKlic('2026-07')).toBe('');
  });

  it.each(['', 'neznámý údaj', '2026-02-29', '2026-02-30T01:02:03Z', '2026-04-31T11:00',
    '2026-07-14T24:00:00Z', '2026-07-14T15:22:05+29:00'])('neukáže neplatný čas %s', (iso) => {
    expect(jenCas(iso)).toBe('');
    expect(denKlic(iso)).toBe('');
    expect(datumCas(iso)).toBe('Neznámý čas');
    expect(datumCasKratce(iso)).toBe('—');
    expect(dlouheDatum(iso)).toBe('Neznámé datum');
    expect(datumHistorie(iso)).toBe('');
  });

  it('bez podpory pražského pásma nezobrazí náhradní čas přístroje', () => {
    const format = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts').mockImplementation(() => { throw new RangeError(); });
    try {
      expect(jenCas(leto)).toBe('');
      expect(denKlic(leto)).toBe('');
      expect(datumCas(leto)).toBe('Neznámý čas');
      expect(datumCasKratce(leto)).toBe('—');
      expect(datumHistorie(leto)).toBe('');
      expect(jenCas('2026-07-14T22:04:09')).toBe('22:04:09');
      expect(denKlic('2026-07-14')).toBe('2026-07-14');
    } finally {
      format.mockRestore();
    }
  });
});
