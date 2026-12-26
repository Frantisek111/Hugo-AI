import { describe, expect, it } from 'vitest';
import { LEKCE_MAX, MAX_ODRAZEK, type Lekce } from '@shared/uceni';
import { akceNavrhu, DRUH_POPIS, pocetOdrazek, popisEfektu, seskupitLekce, souhrnHodnoceni, vRozhovorech, zkontrolovatNavrh } from './uceniModel';

const lekce = (zmena: Partial<Lekce>): Lekce => ({
  id: 'l1', druh: 'fungovalo', skupina: 'odber', text: 'Počítej nahlas při vpichu.', pocet_rozhovoru: 3,
  efekt: { s: 2.5, bez: 1 }, zapnuto: true, ...zmena,
});

describe('akce návrhu', () => {
  const vypnute = [lekce({ zapnuto: false })];
  const schvaleno = { cislo: 1, cas: '2026-01-01T10:00:00Z', kdo: 'Správce', text: '- Rada' };

  it('nabídne odvolání po vypnutí všech lekcí, pouze když ještě platí dřívější rady', () => {
    expect(akceNavrhu({ navrh: '', schvaleno, lekce: vypnute })).toBe('odvolat');
    expect(akceNavrhu({ navrh: '', schvaleno: null, lekce: vypnute })).toBeNull();
    expect(akceNavrhu({ navrh: '', schvaleno: null, lekce: [] })).toBeNull();
    expect(akceNavrhu({ navrh: '', schvaleno, lekce: [lekce({})] })).toBeNull();
    expect(akceNavrhu({ navrh: '- Rada', schvaleno: null, lekce: [lekce({})] })).toBe('schvalit');
  });
});

describe('zkontrolovatNavrh', () => {
  it('prázdný návrh nejde schválit', () => {
    expect(zkontrolovatNavrh('').chyba).toMatch(/prázdný/);
    expect(zkontrolovatNavrh('   \n ').chyba).toMatch(/prázdný/);
  });

  it('přesně LEKCE_MAX znaků jde, o jeden víc ne', () => {
    expect(zkontrolovatNavrh('a'.repeat(LEKCE_MAX)).chyba).toBeNull();
    const k = zkontrolovatNavrh('a'.repeat(LEKCE_MAX + 1));
    expect(k.znaku).toBe(LEKCE_MAX + 1);
    expect(k.chyba).toMatch(String(LEKCE_MAX));
  });

  it('počítá přesný text včetně okrajových mezer', () => {
    expect(zkontrolovatNavrh(`  ${'a'.repeat(LEKCE_MAX)}  \n`).chyba).toMatch(String(LEKCE_MAX));
  });

  it('hlídá počet odrážek', () => {
    const odrazky = (n: number) => Array.from({ length: n }, (_, i) => `- Rada ${i + 1}.`).join('\n');
    expect(zkontrolovatNavrh(odrazky(MAX_ODRAZEK))).toMatchObject({ odrazek: MAX_ODRAZEK, chyba: null });
    expect(zkontrolovatNavrh(odrazky(MAX_ODRAZEK + 1)).chyba).toMatch(/odrážek/);
  });

  it('chybová věta se s délkou nemění (živá oblast ji neohlašuje při každé klávese)', () => {
    expect(zkontrolovatNavrh('a'.repeat(LEKCE_MAX + 1)).chyba).toBe(zkontrolovatNavrh('a'.repeat(LEKCE_MAX + 50)).chyba);
  });
});

describe('pocetOdrazek', () => {
  it('počítá jen řádky začínající pomlčkou nebo tečkou', () => {
    expect(pocetOdrazek('- jedna\n- dvě\nvolný text\n• tři\n-bez mezery')).toBe(3);
  });
});

describe('popisEfektu', () => {
  it('česká desetinná čárka', () => {
    expect(popisEfektu({ s: 2.5, bez: 1 })).toBe('pokles strachu s postupem 2,5 bodu, bez něj 1,0 bodu');
  });
  it('bez jedné strany nelze porovnat', () => {
    expect(popisEfektu({ s: null, bez: 1 })).toBe('pokles strachu zatím nelze porovnat');
    expect(popisEfektu({ s: 2, bez: null })).toBe('pokles strachu zatím nelze porovnat');
  });
});

describe('texty', () => {
  it('skloňuje rozhovory', () => {
    expect(vRozhovorech(1)).toBe('v 1 rozhovoru');
    expect(vRozhovorech(4)).toBe('v 4 rozhovorech');
  });
  it('souhrn hodnocení říká, že důležité se nepoužijí', () => {
    expect(souhrnHodnoceni({ celkem: 0, dulezite: 0, posledni: null })).toBe('Zatím žádný vyhodnocený rozhovor.');
    expect(souhrnHodnoceni({ celkem: 12, dulezite: 0, posledni: null })).toBe('Vyhodnoceno 12 rozhovorů, žádný nebyl označen jako důležitý.');
    expect(souhrnHodnoceni({ celkem: 3, dulezite: 1, posledni: null })).toMatch(/^Vyhodnoceno 3 rozhovory, z toho 1 důležitý\. Důležité rozhovory se pro lekce nikdy nepoužijí\.$/);
  });
  it('každý druh má slovo i tón', () => {
    expect(DRUH_POPIS.chyba).toEqual({ text: 'Chyba Huga', tone: 'danger' });
    expect(DRUH_POPIS.nefungovalo.text).toBe('Nefungovalo');
  });
});

describe('seskupitLekce', () => {
  it('pevné pořadí skupin, prázdné vynechá', () => {
    const s = seskupitLekce([lekce({ id: 'a', skupina: 'obecne' }), lekce({ id: 'b', skupina: 'odber' }), lekce({ id: 'c', skupina: 'odber' })]);
    expect(s.map((x) => [x.id, x.lekce.map((l) => l.id)])).toEqual([['odber', ['b', 'c']], ['obecne', ['a']]]);
  });
});
