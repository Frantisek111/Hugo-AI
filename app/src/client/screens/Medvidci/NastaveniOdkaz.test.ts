import { describe, expect, it } from 'vitest';
import { odkazNastaveni } from './NastaveniOdkaz';

describe('⚙ u medvídka', () => {
  it('otevře panel medvídka na záložce Nastavení medvídka', () => {
    expect(odkazNastaveni('hugo-01')).toBe('/zarizeni?zarizeni=hugo-01&tab=nastaveni');
    expect(odkazNastaveni('a&b')).toBe('/zarizeni?zarizeni=a%26b&tab=nastaveni');
  });
});
