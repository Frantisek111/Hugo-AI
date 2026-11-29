import { describe, expect, it } from 'vitest';
import { popisPacienta, vysledkyProDotaz } from './NovaNavstevaDialog';

describe('Nová návštěva: dítě z nemocničního systému', () => {
  it('řádek ukáže věk a datum narození, chybějící údaje vynechá', () => {
    expect(popisPacienta({ vek: 6, narozeni: '2020-08-29' })).toBe('6 let · nar. 29. 8. 2020');
    expect(popisPacienta({ vek: null, narozeni: '2020-08-29' })).toBe('nar. 29. 8. 2020');
    expect(popisPacienta({ vek: 5, narozeni: null })).toBe('5 let');
    expect(popisPacienta({ vek: null, narozeni: 'nesmysl' })).toBe('');
  });

  it('po změně hledání se staré výsledky neukážou (nejde vybrat dítě, které neodpovídá)', () => {
    const posledni = { dotaz: 'Em', pacienti: ['Ema'] };
    expect(vysledkyProDotaz(posledni, 'Em')).toEqual(['Ema']);
    expect(vysledkyProDotaz(posledni, 'Ja')).toBeNull();
    expect(vysledkyProDotaz(null, '')).toBeNull();
  });
});
