import { describe, expect, it } from 'vitest';
import { LEKCE_MAX, MAX_ODRAZEK, type Lekce, type StavUceni } from '@shared/uceni';
import {
  akceNavrhu, DRUH_POPIS, lzePotvrdit, nazevPrepinace, pocetOdrazek, popisEfektu, pripravitKontrolu,
  seskupitLekce, souhrnHodnoceni, vRozhovorech, zkontrolovatNavrh,
} from './uceniModel';

const lekce = (zmena: Partial<Lekce>): Lekce => ({
  id: 'l1', druh: 'fungovalo', skupina: 'odber', text: 'počítání nahlas', pocet_rozhovoru: 3,
  efekt: { s: 2.5, bez: 1 }, zapnuto: true, ...zmena,
});

describe('akce návrhu', () => {
  const vypnute = [lekce({ zapnuto: false })];
  const navrh = '- Při odběru nabídni dítěti společné počítání nahlas.';
  const schvaleno = { cislo: 1, cas: '2026-01-01T10:00:00Z', kdo: 'Správce', text: navrh };
  const stav: StavUceni = {
    hodnoceni: { celkem: 3, dulezite: 0, posledni: null },
    lekce: [lekce({})], revize: '00000000-0000-4000-8000-000000000001', vynechano: false,
    navrh, schvaleno: null, historie: [],
  };

  it('správce může potvrdit jen stejný náhled a původní ověřený stav', () => {
    const kontrola = pripravitKontrolu(stav)!;
    expect(kontrola.stav).toBe(stav);
    expect(kontrola).toMatchObject({ druh: 'schvalit', text: navrh });
    expect(lzePotvrdit(kontrola, stav, true)).toBe(true);
    expect(lzePotvrdit(kontrola, stav, false)).toBe(false);
    expect(lzePotvrdit(kontrola, { ...stav }, true)).toBe(false);
    expect(lzePotvrdit({ ...kontrola, revize: '00000000-0000-4000-8000-000000000002' }, stav, true)).toBe(false);
    expect(lzePotvrdit({ ...kontrola, text: navrh + ' ' }, stav, true)).toBe(false);
    expect(lzePotvrdit({ ...kontrola, druh: 'odvolat' }, stav, true)).toBe(false);
  });

  it('nenabízí neověřený, nezměněný nebo chybný návrh', () => {
    expect(pripravitKontrolu({ ...stav, revize: '' })).toBeNull();
    expect(pripravitKontrolu({ ...stav, schvaleno })).toBeNull();
    expect(pripravitKontrolu({ ...stav, navrh: ' ' })).toBeNull();
    expect(pripravitKontrolu({ ...stav, navrh: 'a'.repeat(LEKCE_MAX + 1) })).toBeNull();
    expect(pripravitKontrolu({ ...stav, lekce: vypnute })).toBeNull();
  });

  it('u odvolání ukáže platný text a zachová prázdný návrh k odeslání', () => {
    const odvolani = { ...stav, schvaleno, navrh: '', lekce: vypnute };
    const kontrola = pripravitKontrolu(odvolani)!;
    expect(kontrola.stav).toBe(odvolani);
    expect(kontrola).toMatchObject({ druh: 'odvolat', text: schvaleno.text, stav: { navrh: '' } });
    expect(lzePotvrdit(kontrola, odvolani, true)).toBe(true);
    expect(lzePotvrdit(kontrola, odvolani, false)).toBe(false);
    expect(pripravitKontrolu({ ...odvolani, lekce: [lekce({})] })).toBeNull();
    expect(pripravitKontrolu({ ...odvolani, schvaleno: null })).toBeNull();
  });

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
    expect(popisEfektu({ s: 2.5, bez: 1 })).toBe('S postupem 2,5 bodu, bez něj 1,0 bodu.');
    expect(popisEfektu({ s: -0.5, bez: -0 })).toBe('S postupem −0,5 bodu, bez něj 0,0 bodu.');
  });
  it('chybějící údaje nezamění za nulu a zachová naměřenou hodnotu', () => {
    expect(popisEfektu({ s: null, bez: 1 })).toBe('Bez postupu 1,0 bodu. Pro srovnání chybí údaje s postupem.');
    expect(popisEfektu({ s: 0, bez: null })).toBe('S postupem 0,0 bodu. Pro srovnání chybí údaje bez postupu.');
    expect(popisEfektu({ s: null, bez: null })).toBe('Pro porovnání chybí skóre před a po vyšetření.');
  });
});

describe('texty', () => {
  it('název přepínače odliší stejný postup podle vyšetření a odpovídá zobrazené větě', () => {
    expect(nazevPrepinace(lekce({}))).toBe('Odběr krve – počítání nahlas');
    expect(nazevPrepinace(lekce({ skupina: 'ekg' }))).toBe('EKG – počítání nahlas');
    expect(nazevPrepinace(lekce({ skupina: 'obecne', druh: 'chyba', text: 'řekl nebolí to' })))
      .toBe('Obecné – slib, že to nebude bolet');
  });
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
    expect(DRUH_POPIS.fungovalo.text).toBe('Co nabídnout');
    expect(DRUH_POPIS.nefungovalo.text).toBe('Čemu se vyhnout');
  });
});

describe('seskupitLekce', () => {
  it('pevné pořadí skupin, prázdné vynechá', () => {
    const s = seskupitLekce([lekce({ id: 'a', skupina: 'obecne' }), lekce({ id: 'b', skupina: 'odber' }), lekce({ id: 'c', skupina: 'odber' })]);
    expect(s.map((x) => [x.id, x.lekce.map((l) => l.id)])).toEqual([['odber', ['b', 'c']], ['obecne', ['a']]]);
  });
});
