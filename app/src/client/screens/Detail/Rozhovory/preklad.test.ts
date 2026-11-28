import { describe, expect, it } from 'vitest';
import { prekladyDitete } from './preklad';

const dite = (id: string) => ({ typ: 'replika', id, kdo: 'dite' });
const hugo = (id: string, preklad_dite?: string) => ({ typ: 'replika', id, kdo: 'hugo', preklad_dite });

describe('překlady vět dítěte', () => {
  it('překlad z Hugovy repliky patří nejbližší větě dítěte před ní', () => {
    const m = prekladyDitete([dite('a'), hugo('b', 'Bojím se.'), dite('c'), hugo('d', 'Už ne.')]);
    expect([...m]).toEqual([['a', 'Bojím se.'], ['c', 'Už ne.']]);
  });
  it('při dvou větách dítěte za sebou se překlad dostane jen k poslední', () => {
    const m = prekladyDitete([dite('a'), dite('b'), hugo('c', 'Pomůžeš mi?')]);
    expect([...m]).toEqual([['b', 'Pomůžeš mi?']]);
  });
  it('bez překladu, bez věty dítěte a s mezerami nic nepřiřadí', () => {
    expect(prekladyDitete([dite('a'), hugo('b')]).size).toBe(0);
    expect(prekladyDitete([hugo('a', 'Ahoj')]).size).toBe(0);
    expect(prekladyDitete([dite('a'), hugo('b', '   ')]).size).toBe(0);
    expect(prekladyDitete([{ typ: 'rozhovor_start', id: 'x' }, dite('a'), { typ: 'rozhovor_konec', id: 'y' }, hugo('b', 'Ano')]).get('a')).toBe('Ano');
  });
});
