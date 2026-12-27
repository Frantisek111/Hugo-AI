import { describe, expect, it } from 'vitest';
import { souhrnVysledku, type VysledkyRadek } from '@shared/vysetreni';
import { bodyText, cestaSloupce, cislo, dataGrafu, dvaRadky, jeObdobi, MAX_SKUPINA, MIN_SKUPINA, overitVysledky, platnyOdkazVysledku, rozdeleni, sirkaSkupiny, snizeni, strankaVysledku, zmenaText } from './model';

const radek = (navsteva: string, cas: string, pred: number | null, po: number | null): VysledkyRadek => ({
  navsteva, popisek: 'Ema, 6 let', vysetreni: 'odber', oddeleni: 'A', jazyk: 'cs', cas, pred, po, souhrn: null,
});

describe('odkaz na výsledky', () => {
  it('přijímá jen známé, neprázdné a jednoznačné filtry', () => {
    for (const q of ['', 'obdobi=den', 'vysetreni=ekg&oddeleni=Odb%C4%9Bry&obdobi=vse']) {
      expect(platnyOdkazVysledku(new URLSearchParams(q)), q).toBe(true);
    }
    for (const q of [
      'obdobi=rok', 'obdobi=', 'vysetreni=rtg', 'vysetreni=', 'oddeleni=%20', 'oddeleni=' + 'a'.repeat(81),
      'obdobi=den&obdobi=vse', 'vysetreni=ekg&vysetreni=ekg', 'oddeleni=A&oddelen%69=B',
      'vysetren%69=ekg&navic=A', 'format=csv', 'oddelen=A', 'constructor=aaa', '__proto__=x',
    ]) {
      expect(platnyOdkazVysledku(new URLSearchParams(q)), q).toBe(false);
    }
  });
});

describe('ověření celého výběru před zobrazením', () => {
  const filtr = { obdobi: 'vse' } as const;
  const radky = [
    radek('0', '2024-02-29T11:00:00+02:00', 0, 5),
    radek('n-1', '2024-02-29T10:00:00Z', null, 0),
  ];
  const data = { ...filtr, radky, ...souhrnVysledku(radky) };

  it('ponechá starší ID i nulu a řadí podle času bez změny odpovědi', () => {
    const v = overitVysledky(data, filtr, ['A', 'B'])!;
    expect(v.radky.map((r) => r.navsteva)).toEqual(['n-1', '0']);
    expect(dataGrafu(v.radky)).toEqual(radky);
    expect(radky[0].navsteva).toBe('0');
    expect(v).toMatchObject({ pocet_s_merenim: 1, prumer_pred: 0, prumer_po: 5, snizeni_body: -5, snizeni_procent: null });
    expect(overitVysledky({ ...filtr, radky: [], ...souhrnVysledku([]) }, filtr, [])).not.toBeNull();
  });

  it('odmítne i jediný řádek mimo oprávnění nebo výběr', () => {
    const jine = { ...data, radky: [radky[0], { ...radky[1], oddeleni: 'B' }] };
    expect(overitVysledky(jine, filtr, ['A'])).toBeNull();
    expect(overitVysledky(jine, filtr, null)).not.toBeNull();
    expect(overitVysledky(jine, { ...filtr, oddeleni: 'A' }, null)).toBeNull();
    expect(overitVysledky(data, filtr, [])).toBeNull();
    expect(overitVysledky(data, { ...filtr, vysetreni: 'ekg' }, ['A'])).toBeNull();
    expect(overitVysledky(data, { obdobi: 'den' }, null)).toBeNull();
    const bez = { ...data, radky: radky.map((r) => ({ ...r, oddeleni: '' })) };
    expect(overitVysledky(bez, filtr, [''])).toBeNull();
  });

  it('odmítne nesprávný tvar i neplatnou nebo opakovanou návštěvu', () => {
    for (const spatne of [null, {}, { ...data, navic: true }, { ...data, radky: {} }, { ...data, radky: [null, radky[1]] }]) {
      expect(overitVysledky(spatne, filtr, null)).toBeNull();
    }
    for (const zmena of [
      { navsteva: '' }, { navsteva: ' ' }, { navsteva: 'n-1' }, { navsteva: 0 }, { navsteva: 'n\n1' },
      { cas: '2025-02-29T10:00:00Z' }, { cas: '2024-02-29' }, { cas: '2024-02-29T10:00:00+34:00' },
      { popisek: ' ' }, { oddeleni: null }, { souhrn: [] }, { jazyk: 'de' }, { vysetreni: '' }, { vysetreni: 'rtg' },
      { pred: '0' }, { pred: 1.5 }, { pred: -1 }, { po: 6 }, { po: undefined }, { navic: true },
    ]) {
      const spatne = { ...data, radky: [{ ...radky[0], ...zmena }, radky[1]] };
      expect(overitVysledky(spatne, filtr, null), JSON.stringify(zmena)).toBeNull();
    }
  });

  it('ověří každý souhrnný údaj včetně procent při nulovém základu', () => {
    for (const klic of Object.keys(souhrnVysledku(radky))) {
      expect(overitVysledky({ ...data, [klic]: 4 }, filtr, null), klic).toBeNull();
    }
    expect(overitVysledky({ ...data, snizeni_procent: 0 }, filtr, null)).toBeNull();
    expect(overitVysledky({ ...data, prumer_pred: '0' }, filtr, null)).toBeNull();
  });

  it('rozdělí i neúplné návštěvy beze ztrát a graf se drží téže stránky', () => {
    const vse = Array.from({ length: 83 }, (_, i) =>
      radek(String(i), new Date(1_800_000_000_000 - i * 1000).toISOString(), i === 41 ? null : 0, null));
    const stranky = [0, 1, 2].map((i) => strankaVysledku(vse, i));
    expect(stranky).toMatchObject([
      { od: 1, do: 40, predchozi: false, dalsi: true },
      { od: 41, do: 80, predchozi: true, dalsi: true },
      { od: 81, do: 83, predchozi: true, dalsi: false },
    ]);
    expect(stranky.flatMap((s) => s.radky)).toEqual(vse);
    expect(dataGrafu(stranky[1].radky)).toEqual(vse.slice(40, 80).filter((r) => r.pred !== null).reverse());
    expect(strankaVysledku(vse.slice(0, 40), 0)).toMatchObject({ predchozi: false, dalsi: false });
    expect(strankaVysledku(vse.slice(0, 80), 1)).toMatchObject({ do: 80, dalsi: false });
  });
});

describe('texty čísel', () => {
  it('porovnává hodnocení u stejné návštěvy a rozliší nulu i obě chybějící hodnoty', () => {
    const data = [[4, 1], [1, 4], [0, 0], [1, 0], [null, 2], [3, null], [null, null]];
    expect(rozdeleni(data.map(([pred, po], i) => radek(String(i), '', pred, po))))
      .toEqual({ nizsi: 2, stejne: 1, vyssi: 1, neuplne: 3 });
    expect(snizeni({ snizeni_body: null, snizeni_procent: null }).nadpis).toBe('Změna strachu');
    expect(snizeni({ snizeni_body: 0, snizeni_procent: 1 }).doplnek).toContain('zaokrouhlení');
    expect(snizeni({ snizeni_body: 0.1, snizeni_procent: 0 }).doplnek).not.toContain('0 %');
  });

  it('píše česká desetinná čísla a skloňuje body', () => {
    expect(cislo(3.8)).toBe('3,8');
    expect(cislo(null)).toBe('—');
    expect([bodyText(1), bodyText(3), bodyText(5), bodyText(2.4)]).toEqual(['1 bod', '3 body', '5 bodů', '2,4 bodu']);
  });

  it('snížení, zvýšení, beze změny a bez dat se nepletou', () => {
    expect(snizeni({ snizeni_body: 2.4, snizeni_procent: 63 })).toMatchObject({ nadpis: 'Snížení strachu', hodnota: 'o 2,4 bodu', doplnek: expect.stringContaining('63 % méně') });
    expect(snizeni({ snizeni_body: -1, snizeni_procent: -25 })).toMatchObject({ nadpis: 'Zvýšení strachu', hodnota: 'o 1 bod', doplnek: expect.stringContaining('25 % více') });
    expect(snizeni({ snizeni_body: 0, snizeni_procent: 0 }).hodnota).toBe('beze změny');
    expect(snizeni({ snizeni_body: null, snizeni_procent: null }).hodnota).toBe('—');
    expect(snizeni({ snizeni_body: 1.5, snizeni_procent: null }).doplnek).not.toContain('%');
  });

  it('sloupec Změna', () => {
    expect([zmenaText(4, 1), zmenaText(1, 3), zmenaText(2, 2), zmenaText(4, null), zmenaText(null, 0)]).toEqual(['klesl o 3', 'stoupl o 2', 'beze změny', '—', '—']);
  });
});

describe('graf', () => {
  it('bere jen děti s nějakou hodnotou (i nulou) a řadí od nejstaršího', () => {
    const d = dataGrafu([radek('c', '2026-11-28T12:00:00Z', 4, 0), radek('x', '2026-11-28T11:00:00Z', null, null), radek('a', '2026-11-27T09:00:00Z', null, 0)]);
    expect(d.map((r) => r.navsteva)).toEqual(['a', 'c']);
  });

  it('popisek rozdělí na dva řádky a dlouhé jméno zkrátí', () => {
    expect(dvaRadky('Ema, 6 let', 12)).toEqual(['Ema', '6 let']);
    expect(dvaRadky('Dítě 28.11. 10:42', 14)).toEqual(['Dítě', '28.11. 10:42']);
    expect(dvaRadky('Bartoloměj Maxmilián, 10 let', 12)).toEqual(['Bartoloměj…', '10 let']);
    expect(dvaRadky('Ema', 12)).toEqual(['Ema', '']);
  });

  it('šířka skupiny má meze a sloupec nulové výšky nevyrobí neplatnou cestu', () => {
    expect(sirkaSkupiny(1000, 2)).toBe(MAX_SKUPINA);
    expect(sirkaSkupiny(500, 40)).toBe(MIN_SKUPINA);
    expect(sirkaSkupiny(600, 5)).toBe(120);
    expect(cestaSloupce(0, 10, 22, 2)).toContain('V12');
    expect(cestaSloupce(0, 10, 22, 0)).not.toContain('NaN');
  });

  it('pozná platné období z adresy', () => {
    expect(jeObdobi('mesic')).toBe(true);
    expect(jeObdobi('rok')).toBe(false);
    expect(jeObdobi(null)).toBe(false);
  });
});
