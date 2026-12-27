import { describe, expect, it } from 'vitest';
import type { Navsteva } from '../../shared/vysetreni.js';
import { filtrovat, sestavitVysledky, vysledkyCsv, zacatekObdobi } from './vysledky.js';

/** místní čas počítače (nemocnice) */
const mistni = (den: number, hodina = 10, minuta = 42) => new Date(2026, 10, den, hodina, minuta);
const TED = mistni(28, 15, 0).getTime();

let n = 0;
function navsteva(navic: Partial<Navsteva> & { pred?: number | null; po?: number | null } = {}): Navsteva {
  const { pred = null, po = null, ...zbytek } = navic;
  return {
    id: `n-${++n}`, zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 1', vysetreni: 'odber',
    jazyk: 'cs', dite_jmeno: 'Ema', dite_vek: '6', zacatek: mistni(28).toISOString(), konec: null, faze_aktualni: null,
    casova_osa: [], strach: { pred, po, behem: [] }, souhrn: null, anonymizovano: false, ...zbytek,
  };
}

describe('výsledky', () => {
  it('prázdná data: nuly a null, žádné vymyšlené řádky', () => {
    expect(sestavitVysledky([], 'vse')).toEqual({
      obdobi: 'vse', pocet_vysetreni: 0, pocet_s_merenim: 0, prumer_pred: null, prumer_po: null,
      snizeni_body: null, snizeni_procent: null, radky: [],
    });
  });

  it('průměry jen z návštěv s „před" i „po"; ostatní se počítají jako vyšetření', () => {
    const v = sestavitVysledky([
      navsteva({ pred: 4, po: 1 }), navsteva({ pred: 5, po: 2 }), navsteva({ pred: 3, po: 2 }),
      navsteva({ pred: 5 }), navsteva({ po: 0 }), navsteva(),
    ], 'vse');
    expect(v).toMatchObject({ pocet_vysetreni: 6, pocet_s_merenim: 3, prumer_pred: 4, prumer_po: 1.7, snizeni_body: 2.3, snizeni_procent: 58 });
    expect(v.radky).toHaveLength(6);
  });

  it('odečítá zobrazené průměry, procenta počítá před zaokrouhlením a řadí podle okamžiku', () => {
    const v = sestavitVysledky([
      navsteva({ pred: 4, po: 1, zacatek: '2026-03-01T10:00:00+02:00' }),
      navsteva({ pred: 2, po: 2, zacatek: '2026-03-01T09:00:00Z' }),
      navsteva({ pred: 1, po: 2, zacatek: '2026-03-01T07:00:00Z' }),
      navsteva({ pred: null, po: 0, zacatek: '2026-03-01T06:00:00Z' }),
    ], 'vse');
    expect(v).toMatchObject({ pocet_vysetreni: 4, pocet_s_merenim: 3, prumer_pred: 2.3, prumer_po: 1.7, snizeni_body: 0.6, snizeni_procent: 29 });
    expect(v.radky.map((r) => r.pred)).toEqual([2, 4, 1, null]);
  });

  it('procenta jsou null, když byl strach před nulový; zhoršení je záporné', () => {
    expect(sestavitVysledky([navsteva({ pred: 0, po: 0 })], 'vse')).toMatchObject({ snizeni_body: 0, snizeni_procent: null });
    expect(sestavitVysledky([navsteva({ pred: 2, po: 3 })], 'vse')).toMatchObject({ snizeni_body: -1, snizeni_procent: -50 });
  });

  it('odliší nulu od chybějících nebo neplatných hodnot ve starších záznamech', () => {
    const v = sestavitVysledky([
      navsteva({ pred: 0, po: 2 }), navsteva({ pred: 7, po: 0 }), navsteva({ pred: 3, po: -1 }),
      navsteva({ pred: 1.5, po: 0 }), navsteva({ pred: 4, po: Number.NaN }),
    ], 'vse');
    expect(v).toMatchObject({ pocet_vysetreni: 5, pocet_s_merenim: 1, prumer_pred: 0, prumer_po: 2, snizeni_body: -2, snizeni_procent: null });
    expect(v.radky.map((r) => [r.pred, r.po])).toEqual([[0, 2], [null, 0], [3, null], [null, 0], [4, null]]);
  });

  it('po anonymizaci nenechá ve výsledcích ani v exportu zbylé jméno, věk či text předání', () => {
    const v = sestavitVysledky([navsteva({
      anonymizovano: true, pred: 2, po: 1, souhrn: { text: 'Soukromá poznámka', cas: mistni(28).toISOString() },
    })], 'den');
    expect(v.radky[0]).toMatchObject({ popisek: 'Dítě 28.11. 10:42', souhrn: null, pred: 2, po: 1 });
    expect(vysledkyCsv(v.radky)).not.toMatch(/Ema|6 let|Soukromá/);
  });

  it.each([
    ['Ema', '6', 'Ema, 6 let'], ['Jan', '1', 'Jan, 1 rok'], ['Ola', '3', 'Ola, 3 roky'], ['Míša', '', 'Míša'],
    ['', '', 'Dítě 28.11. 10:42'], ['', '6', 'Dítě 28.11. 10:42'],
  ])('popisek %s/%s → %s', (dite_jmeno, dite_vek, popisek) => {
    expect(sestavitVysledky([navsteva({ dite_jmeno, dite_vek })], 'vse').radky[0].popisek).toBe(popisek);
  });

  it('řádek nese čísla, jazyk, souhrn, nejnovější první', () => {
    const starsi = navsteva({ zacatek: mistni(27).toISOString() });
    const novejsi = navsteva({ vysetreni: 'odber', jazyk: 'uk', pred: 4, po: 1, souhrn: { text: 's', cas: mistni(28).toISOString() } });
    const v = sestavitVysledky([starsi, novejsi], 'tyden');
    expect(v.radky.map((r) => r.navsteva)).toEqual([novejsi.id, starsi.id]);
    expect(v.radky[0]).toEqual({
      navsteva: novejsi.id, popisek: 'Ema, 6 let', vysetreni: 'odber', oddeleni: 'Odběry', jazyk: 'uk',
      cas: novejsi.zacatek, pred: 4, po: 1, souhrn: 's',
    });
  });

  it('období podle místních dnů: den = dnes, týden = 7 dní, měsíc = 30 dní', () => {
    const seznam = [28, 22, 21, 1].map((den) => navsteva({ zacatek: mistni(den, 0, 5).toISOString() }));
    const davno = navsteva({ zacatek: new Date(2026, 9, 29, 12).toISOString() });
    const pocet = (obdobi: 'den' | 'tyden' | 'mesic' | 'vse') => filtrovat([...seznam, davno], { od: zacatekObdobi(obdobi, TED) }).length;
    expect([pocet('den'), pocet('tyden'), pocet('mesic'), pocet('vse')]).toEqual([1, 2, 4, 5]);
  });

  it('návštěvy bez vyšetření a neznámé kódy nemění počty, průměry ani export', () => {
    const seznam = ['', 'neznáme', 'constructor', '__proto__'].map((vysetreni) =>
      navsteva({ vysetreni, dite_jmeno: 'Max', pred: 5, po: 0 }));
    const v = sestavitVysledky([...seznam, navsteva({ pred: 2, po: 2 })], 'den');
    expect(v).toMatchObject({ pocet_vysetreni: 1, pocet_s_merenim: 1, prumer_pred: 2, prumer_po: 2 });
    expect(vysledkyCsv(v.radky)).not.toContain('Max');
  });

  it('filtry oddělení, vyšetření, zařízení a rozsah času zachovají návštěvu bez vyšetření jen mimo filtr výkonu', () => {
    const a = navsteva({ vysetreni: '' });
    const b = navsteva({ vysetreni: 'ekg', oddeleni: 'EKG', zarizeni: 'hugo-02', zacatek: mistni(20).toISOString() });
    const ids = (f: Parameters<typeof filtrovat>[1]) => filtrovat([a, b], f).map((x) => x.id);
    expect(ids({})).toEqual([a.id, b.id]);
    expect(ids({ oddeleni: 'EKG' })).toEqual([b.id]);
    expect(ids({ vysetreni: 'odber' })).toEqual([]);
    expect(ids({ vysetreni: 'ekg' })).toEqual([b.id]);
    expect(ids({ zarizeni: 'hugo-01' })).toEqual([a.id]);
    expect(ids({ od: mistni(25).getTime() })).toEqual([a.id]);
    expect(ids({ do: mistni(25).getTime() })).toEqual([b.id]);
  });
});

describe('CSV výsledků', () => {
  it('BOM, středník, CRLF, český popis; prázdná data = jen hlavička', () => {
    const csv = vysledkyCsv(sestavitVysledky([], 'vse').radky);
    expect(csv).toBe('﻿Datum a čas;Dítě;Vyšetření;Oddělení;Jazyk;Strach před;Strach po;Snížení;Předání pro sestru\r\n');
  });

  it('řádek na návštěvu; neznámá čísla prázdná; záporné snížení zůstane číslem', () => {
    const csv = vysledkyCsv(sestavitVysledky([navsteva({ pred: 2, po: 3 }), navsteva({ zacatek: mistni(27).toISOString() })], 'vse').radky);
    const radky = csv.trimEnd().split('\r\n');
    expect(radky[1]).toBe('28.11.2026 10:42;Ema, 6 let;Odběr krve;Odběry;Čeština;2;3;-1;');
    expect(radky[2]).toBe('27.11.2026 10:42;Ema, 6 let;Odběr krve;Odběry;Čeština;;;;');
  });

  it('ochrana proti vzorcům a uvozování', () => {
    const csv = vysledkyCsv(sestavitVysledky([navsteva({
      dite_jmeno: '=HYPERLINK("http://zlo")', dite_vek: '', oddeleni: '+cmd',
      souhrn: { text: '@SUM(A1)\n2. řádek; se středníkem', cas: mistni(28).toISOString() },
    })], 'vse').radky);
    expect(csv).toContain(`"'=HYPERLINK(""http://zlo"")"`);
    expect(csv).toContain(`;'+cmd;`);
    expect(csv).toContain(`"'@SUM(A1)\n2. řádek; se středníkem"`);
  });
});
