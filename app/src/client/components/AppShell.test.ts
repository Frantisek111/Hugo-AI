import { describe, expect, it } from 'vitest';
import { polozkyMenu } from './AppShell';

describe('hlavní menu podle role', () => {
  it('sestra má 5 položek bez Zařízení, správce navíc Zařízení jako poslední', () => {
    expect(polozkyMenu(false).map((p) => p.label)).toEqual(['Medvídci', 'Návštěvy', 'Rodiče', 'Upozornění', 'Výsledky']);
    expect(polozkyMenu(true).map((p) => p.label)).toEqual(['Medvídci', 'Návštěvy', 'Rodiče', 'Upozornění', 'Výsledky', 'Zařízení']);
    expect(polozkyMenu(true).at(-1)?.to).toBe('/zarizeni');
  });
});
