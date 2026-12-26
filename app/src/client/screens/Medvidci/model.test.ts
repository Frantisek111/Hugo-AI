import { describe, expect, it } from 'vitest';
import type { UlozenaUdalost, Upozorneni } from '@shared/udalosti';
import type { Krok } from '@shared/protokol';
import type { PohledZarizeni } from '../../lib/zarizeni';
import {
  hlavniAkce, ikonaUpozorneni, planKarty, posledniDveRadky, predchoziKrok, rozdelit, souhrnHlavicky, souhrnOstatnich,
  stavSlovem, textAktualnihoKroku, textStrachu, textUpozorneni, upozorneniKarty, zkratit,
} from './model';

const u = (z: Partial<Upozorneni>): Upozorneni => ({
  id: z.id ?? 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: 'pokoj 12', cas: '2026-11-28T10:00:00.000Z',
  uroven: 'info', popis: 'p', citace: 'je mi zima', zdroj: 'medvidek', stav: 'nove', volat: false, eskalovano: false, ponechat: false, ...z,
});

const ODBER: readonly Krok[] = ['priprava', 'gumicka', 'dezinfekce', 'vpich', 'hotovo'];

describe('Medvídci: upozornění na kartě', () => {
  it.each([{ domov: true }, { predchozi: true }])('nikdy nepřiřadí hlášení z domova ani z dřívější návštěvy aktuálnímu dítěti (%#)', (puvod) => {
    const ostatni = [u({ ...puvod, prosba: true }), u({ ...puvod, uroven: 'dulezite' }), u(puvod)];
    expect(upozorneniKarty(ostatni, 'hugo-01')).toEqual({ prosby: [], dulezite: [], info: [] });
  });

  it('čekající smazání odliší od potvrzení klidu i po odpojení', () => {
    const p = { device: { nazev: 'Hugo' }, stav: 'offline', vydan: false, spojeni: { nepotvrzeno: 'vratit' } } as PohledZarizeni;
    const s = rozdelit([p]);
    expect(s.volni).toEqual([]);
    expect(souhrnOstatnich(s.ostatni)).toBe('1 čeká na potvrzení příkazu');
    expect(stavSlovem(p)).toEqual({ slovo: 'čeká na potvrzení smazání', tone: 'warn' });
  });

  it('medvídek v rozhovoru se nenabízí k vydání', () => {
    const p = { device: { nazev: 'Hugo' }, stav: 'online', vydan: false, vRozhovoru: true } as PohledZarizeni;
    const s = rozdelit([p]);
    expect(s.volni).toEqual([]);
    expect(souhrnOstatnich(s.ostatni)).toBe('1 v rozhovoru');
  });

  it('prosba = žlutá, důležité = oranžová, informace = tečka, naléhavé a cizí ne', () => {
    const l = [
      u({ id: 'prosba', prosba: true, vzkaz: 'Chce deku' }),
      u({ id: 'dul', uroven: 'dulezite' }),
      u({ id: 'info' }),
      u({ id: 'nal', uroven: 'nalehave', volat: true }),
      u({ id: 'cizi', zarizeni: 'hugo-02', prosba: true }),
      u({ id: 'hotove', uroven: 'dulezite', stav: 'vyreseno' }),
    ];
    const k = upozorneniKarty(l, 'hugo-01');
    expect(k.prosby.map((x) => x.id)).toEqual(['prosba']);
    expect(k.dulezite.map((x) => x.id)).toEqual(['dul']);
    expect(k.info.map((x) => x.id)).toEqual(['info']);
  });

  it('vyřizovaná prosba zůstává (šedě), čekající je první; přečtená informace zmizí', () => {
    const k = upozorneniKarty([
      u({ id: 'jde', prosba: true, stav: 'jde', cas: '2026-11-28T09:00:00.000Z' }),
      u({ id: 'nova', prosba: true, cas: '2026-11-28T10:00:00.000Z' }),
      u({ id: 'info-jde', stav: 'jde' }),
    ], 'hugo-01');
    expect(k.prosby.map((x) => x.id)).toEqual(['nova', 'jde']);
    expect(k.info).toEqual([]);
  });

  it('eskalovaná prosba je přivolání (oranžová), tichý duplikát důležitého jen tečka', () => {
    const k = upozorneniKarty([
      u({ id: 'esk', prosba: true, eskalovano: true, volat: true }),
      u({ id: 'dup', uroven: 'dulezite', potlaceno: true }),
    ], 'hugo-01');
    expect(k.prosby).toEqual([]);
    expect(k.dulezite.map((x) => x.id)).toEqual(['esk']);
    expect(k.info.map((x) => x.id)).toEqual(['dup']);
  });

  it('text: kratce, jinak vzkaz, jinak popis; nejvýš 60 znaků', () => {
    expect(textUpozorneni({ kratce: 'Chce deku', vzkaz: 'Je mu zima, chce deku', popis: 'x' })).toBe('Chce deku');
    expect(textUpozorneni({ kratce: '  ', vzkaz: 'Chce pít', popis: 'x' })).toBe('Chce pít');
    expect(textUpozorneni({ popis: 'Bolí ho ruka' })).toBe('Bolí ho ruka');
    expect(textUpozorneni({ popis: '' })).toBe('Podrobnosti v Upozornění');
    const dlouhy = textUpozorneni({ popis: 'a'.repeat(100) });
    expect(dlouhy).toHaveLength(60);
    expect(dlouhy.endsWith('…')).toBe(true);
    expect(zkratit('krátké')).toBe('krátké');
  });

  it('ikona z upozornění, u prosby bez ikony „jiné“', () => {
    expect(ikonaUpozorneni({ ikona: 'deka' })).toBe('deka');
    expect(ikonaUpozorneni({ prosba: true })).toBe('jine');
    expect(ikonaUpozorneni({})).toBeNull();
  });
});

describe('Medvídci: kroky', () => {
  it('hlavní tlačítko: začít, další krok, hotovo, vrátit', () => {
    expect(hlavniAkce(ODBER, null)).toMatchObject({ druh: 'krok', krok: 'priprava', text: 'Začít: Příprava' });
    expect(hlavniAkce(ODBER, 'gumicka')).toMatchObject({ druh: 'krok', krok: 'dezinfekce', text: 'Další krok: Dezinfekce', posledni: false });
    expect(hlavniAkce(ODBER, 'vpich')).toMatchObject({ druh: 'krok', krok: 'hotovo', text: 'Hotovo', posledni: true });
    expect(hlavniAkce(ODBER, 'hotovo')).toEqual({ druh: 'vratit', text: 'Odepnout pacienta' });
    expect(hlavniAkce([], null).druh).toBe('vratit');
  });

  it('krok zpět jen když je kam', () => {
    expect(predchoziKrok(ODBER, null)).toBeNull();
    expect(predchoziKrok(ODBER, 'priprava')).toBeNull();
    expect(predchoziKrok(ODBER, 'vpich')).toBe('dezinfekce');
    expect(predchoziKrok(ODBER, 'hotovo')).toBe('vpich');
  });

  it('text aktuálního kroku pro čtečku', () => {
    expect(textAktualnihoKroku(ODBER, null)).toBe('Vyšetření ještě nezačalo');
    expect(textAktualnihoKroku(ODBER, 'vpich')).toBe('Teď: Vpich, krok 4 z 5');
    expect(textAktualnihoKroku(ODBER, 'hotovo')).toBe('Vyšetření je hotové');
  });
});

describe('Medvídci: strach, plán, rozhovor', () => {
  it('strach nikdy s otazníkem', () => {
    expect(textStrachu(4)).toBe('4 z 5');
    expect(textStrachu(0)).toBe('0 z 5');
    expect(textStrachu(null)).toBe('neměřeno');
    expect(textStrachu(undefined)).toBe('neměřeno');
    expect(textStrachu(Number.NaN)).toBe('neměřeno');
  });

  it('plán a příprava', () => {
    expect(planKarty(null)).toBeNull();
    expect(planKarty({
      vysetreni: 'odber',
      plan: { text: '  Budu mačkat Huga  ', zdroj: 'max', cas: '' },
      priprava: [{ krok: 'priprava', jak: 'vysvetleno', cas: '' }, { krok: 'vpich', jak: 'zkouska', cas: '' }, { krok: 'gel', jak: 'zkouska', cas: '' }],
    })).toEqual({ plan: 'Budu mačkat Huga', pripraveno: 2, celkem: 5 });
    expect(planKarty({ vysetreni: 'ekg', plan: null })).toEqual({ plan: null, pripraveno: 0, celkem: 4 });
  });

  type Replika = Extract<UlozenaUdalost, { typ: 'replika' }>;
  const r = (kdo: 'dite' | 'hugo', text: string, cas: string, z: Partial<Replika> = {}): Replika =>
    ({ id: `${kdo}-${cas}`, typ: 'replika', kdo, text, cas, prijato: cas, zarizeni: 'hugo-01', ts: 0, uptime_ms: 0, ...z }) as Replika;

  it('poslední dva řádky v pořadí, česky', () => {
    expect(posledniDveRadky({ hugo: null, dite: null })).toEqual([]);
    const radky = posledniDveRadky({
      dite: r('dite', 'Мені страшно', '2026-11-28T10:00:01Z'),
      hugo: r('hugo', 'Я з тобою', '2026-11-28T10:00:05Z', { preklad: 'Jsem s tebou', preklad_dite: 'Bojím se' }),
    });
    expect(radky).toEqual([
      { kdo: 'dite', text: 'Bojím se', cas: '2026-11-28T10:00:01Z' },
      { kdo: 'hugo', text: 'Jsem s tebou', cas: '2026-11-28T10:00:05Z' },
    ]);
    // dítě promluvilo až po Hugovi: Hugův překlad k němu nepatří
    const pozdeji = posledniDveRadky({
      hugo: r('hugo', 'Ahoj', '2026-11-28T10:00:00Z', { preklad_dite: 'staré' }),
      dite: r('dite', 'Ahoj Hugo', '2026-11-28T10:00:09Z'),
    });
    expect(pozdeji.map((x) => `${x.kdo}:${x.text}`)).toEqual(['hugo:Ahoj', 'dite:Ahoj Hugo']);
  });
});

describe('Medvídci: rozdělení a stav', () => {
  const p = (id: string, z: Partial<PohledZarizeni>): PohledZarizeni =>
    ({ device: { id, nazev: id } as PohledZarizeni['device'], spojeni: { pripojeno: true, stav: 'klid' } as PohledZarizeni['spojeni'],
      stav: 'online', stavText: '', tone: 'ok', videnoNaposled: null, vydan: false, vRozhovoru: false, ...z });

  it('neoznačuje navazování spojení za rozhovor nebo za volného medvídka', () => {
    const stav = (stav: string | null) => ({ pripojeno: true, stav }) as PohledZarizeni['spojeni'];
    const s = rozdelit([
      p('a', { spojeni: stav('start') }), p('b', { spojeni: stav(null) }), p('c', { spojeni: stav('mluví') }),
      p('d', { vRozhovoru: true }), p('e', { spojeni: stav('wifi') }), p('f', { spojeni: null }),
    ]);
    expect(s.volni).toEqual([]);
    expect(souhrnOstatnich(s.ostatni)).toBe('2 v rozhovoru, 4 čekají na potvrzení stavu');
    expect(stavSlovem(s.ostatni[1]).slovo).toBe('čekám na stav');
  });

  it('u dítěte (i offline), volní jen online, zbytek do řádku', () => {
    const s = rozdelit([
      p('c', { vydan: true, stav: 'offline' }), p('a', { vydan: true }), p('b', {}), p('d', { stav: 'offline' }),
      p('e', { stav: 'neznamy' }), p('f', { stav: 'chyba' }), p('g', { stav: 'offline' }),
    ]);
    expect(s.uDiteti.map((x) => x.device.id)).toEqual(['a', 'c']);
    expect(s.volni.map((x) => x.device.id)).toEqual(['b']);
    expect(s.ostatni.map((x) => x.device.id)).toEqual(['d', 'e', 'f', 'g']);
    expect(souhrnOstatnich(s.ostatni)).toBe('2 odpojení, 1 nespárovaný, 1 s chybou');
    expect(souhrnHlavicky(s)).toBe('2 u dětí, 1 volný');
    expect(souhrnHlavicky({ uDiteti: [], volni: [], ostatni: [] })).toBe('0 u dětí, 0 volných');
  });

  it('stav slovem s barvou', () => {
    const sp = (stav: string) => ({ stav, pripojeno: true }) as unknown as PohledZarizeni['spojeni'];
    expect(stavSlovem({ stav: 'online', spojeni: sp('mluví') })).toEqual({ slovo: 'mluví', tone: 'ok' });
    expect(stavSlovem({ stav: 'online', spojeni: sp('poslouchá') }).slovo).toBe('poslouchá');
    expect(stavSlovem({ stav: 'online', spojeni: sp('klid') }).slovo).toBe('ticho');
    expect(stavSlovem({ stav: 'offline', spojeni: null })).toEqual({ slovo: 'odpojený', tone: 'offline' });
    expect(stavSlovem({ stav: 'chyba', spojeni: null }).tone).toBe('danger');
  });
});
