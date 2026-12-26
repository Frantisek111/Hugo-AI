import { describe, expect, it } from 'vitest';
import { ceskeDatum, popisPacienta, vysledkyProDotaz } from '../../iris/pacient';

describe('Nová návštěva: dítě z nemocničního systému', () => {
  it('řádek ukáže věk a datum narození, chybějící údaje vynechá', () => {
    expect(popisPacienta({ vek: 6, narozeni: '2020-08-29' })).toBe('6 let · nar. 29. 8. 2020');
    expect(popisPacienta({ vek: null, narozeni: '2020-08-29' })).toBe('nar. 29. 8. 2020');
    expect(popisPacienta({ vek: 5, narozeni: null })).toBe('5 let');
    expect(popisPacienta({ vek: null, narozeni: 'nesmysl' })).toBe('');
  });

  it('kalendářní den nezávisí na časovém pásmu a používá české tvary věku', () => {
    expect(ceskeDatum('7. 3. 2025')).toBe('2025-03-07');
    expect(ceskeDatum('29.02.2024')).toBe('2024-02-29');
    expect(ceskeDatum('29.2.2025')).toBeUndefined();
    expect(ceskeDatum('1/2/2024')).toBeUndefined();
    expect(popisPacienta({ vek: 1, narozeni: '2024-02-30' })).toBe('1 rok');
    expect(popisPacienta({ vek: 4, narozeni: null })).toBe('4 roky');
  });

  it('po změně hledání se staré výsledky neukážou (nejde vybrat dítě, které neodpovídá)', () => {
    const posledni = { dotaz: 'Em', pacienti: ['Ema'] };
    expect(vysledkyProDotaz(posledni, 'Em')).toEqual(['Ema']);
    expect(vysledkyProDotaz(posledni, 'Ja')).toBeNull();
    expect(vysledkyProDotaz(null, '')).toBeNull();
  });
});
