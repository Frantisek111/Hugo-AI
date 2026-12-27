import { describe, expect, it } from 'vitest';
import { CilPredani, cilPredani, stejnyCil } from './predani';

const vyber = { mac: '02:00:00:00:00:01', oddeleni: 'Odběry', nazev: 'Bruno', umisteni: '' };

describe('Vybraný medvídek při předání', () => {
  it('uchová jen původní označení, párování, oddělení a místo', () => {
    const d = { ...vyber, id: 'hugo-01', CHILD_NAME: 'Týna', poznamka: 'Nezobrazovat', DEFAULT_VOLUME: 50 };
    const pred = cilPredani(d);
    expect(CilPredani.parse(pred)).toEqual(vyber);
    d.DEFAULT_VOLUME = 0;
    expect(stejnyCil(pred, d)).toBe(true);
    d.umisteni = 'Pokoj 7';
    expect(pred.umisteni).toBe('');
    expect(stejnyCil(pred, d)).toBe(false);
  });

  it.each(['mac', 'oddeleni', 'nazev', 'umisteni'] as const)('vyžaduje původní pole %s i při shodě ostatních hodnot', (klic) => {
    expect(CilPredani.safeParse({ ...vyber, [klic]: undefined }).success).toBe(false);
    expect(stejnyCil(vyber, { ...vyber, [klic]: vyber[klic] + ' ' })).toBe(false);
  });

  it('nepřijme nadbytečný údaj ani neplatný formát', () => {
    for (const zmena of [{ id: 'hugo-01' }, { nazev: '' }, { mac: '0'.repeat(18) }, { umisteni: 'P'.repeat(81) }]) {
      expect(CilPredani.safeParse({ ...vyber, ...zmena }).success).toBe(false);
    }
  });
});
