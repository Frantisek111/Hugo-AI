import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { ZaznamCinnosti } from '../shared/ucty.js';
import { cinnostiCsv, nacistCinnosti } from './audit.js';

const kdo = { id: 'sestra-1', jmeno: 'Zkušební sestra' };
const zaklad = { cas: '2026-03-16T08:13:59.000Z', uzivatel: kdo, zarizeni: 'hugo-07' };
const hlavicka = '\uFEFFČas;Uživatel;Akce;Popis;Medvídek;Reakce (s)\r\n';
const slozky: string[] = [];

function historie(...radky: unknown[]) {
  const slozka = mkdtempSync(path.join(os.tmpdir(), 'hugo-audit-'));
  slozky.push(slozka);
  const soubor = path.join(slozka, 'audit.jsonl');
  writeFileSync(soubor, radky.map((z) => JSON.stringify(z)).join('\n') + '\n{"nedopsano":');
  return soubor;
}

afterEach(() => {
  for (const slozka of slozky.splice(0)) rmSync(slozka, { recursive: true, force: true });
});

describe('záznam činností bez údajů pacientů', () => {
  it('omezuje výsledek až po výběru uživatele na 5 000 nejnovějších činností', () => {
    const radky = Array.from({ length: 5001 }, (_, i) => ({ ...zaklad, akce: 'prihlaseni', popis: String(i) }));
    const soubor = historie(...radky, { ...radky[0], uzivatel: null });
    const data = nacistCinnosti({ uzivatel: kdo.id }, undefined, soubor);
    expect(data).toHaveLength(5000);
    expect(data[0].popis).toBe('5000');
    expect(data.at(-1)?.popis).toBe('1');
  });

  it('porovnává skutečný čas i u starších řádků s jiným posunem nebo bez milisekund', () => {
    const radek = { ...zaklad, akce: 'prihlaseni', popis: 'Přihlášení' };
    const soubor = historie(
      { ...radek, cas: '2024-02-29T22:59:59.999Z' },
      { ...radek, cas: '2024-03-01T00:00:00+01:00' },
      { ...radek, cas: '2024-02-29T23:00:00Z' },
      { ...radek, cas: '2024-02-29T23:00:00.001Z' },
    );
    const mez = '2024-02-29T23:00:00.000Z';
    expect(nacistCinnosti({ od: mez, do: mez }, 10, soubor).map((z) => z.cas))
      .toEqual(['2024-02-29T23:00:00Z', '2024-03-01T00:00:00+01:00']);
    expect(() => nacistCinnosti({ od: 'chyba' }, 10, soubor)).toThrow();
  });

  it('u exportu záznamu připustí v popisu jen počet řádků', () => {
    const radek = { ...zaklad, akce: 'export_zaznamu', popis: 'Export záznamu činností do CSV (počet řádků 14)' };
    const soubor = historie(radek, { ...radek, popis: radek.popis + ' jméno z filtru' });
    const data = nacistCinnosti({}, 10, soubor);
    expect(data.map((z) => z.popis)).toEqual(['Export záznamu činností do CSV', radek.popis]);
    expect(cinnostiCsv(data)).not.toContain('jméno z filtru');
  });

  it('odliší chybějící soubor od chyby čtení', () => {
    const slozka = path.dirname(historie());
    expect(nacistCinnosti({}, 1, path.join(slozka, 'chybi.jsonl'))).toEqual([]);
    expect(() => nacistCinnosti({}, 1, slozka)).toThrow();
  });

  it('skryje obě podoby vrácení i vydání z nemocničního systému, původní soubor zůstane beze změny', () => {
    const stare: ZaznamCinnosti[] = [
      { ...zaklad, akce: 'vydat', popis: 'Bruno → Anička (A) → B, věk 9, odběr krve (z nemocničního systému)' },
      { ...zaklad, akce: 'vratit', popis: 'Pacient odepnut od medvídka Bruno (Anička, věk 9, odběr krve)' },
      { ...zaklad, akce: 'vratit', popis: 'Bruno vrácen (Anička (A)\nB, věk 9, odběr krve)' },
      { ...zaklad, akce: 'vydat', popis: 'Anička, věk 9, odběr krve' },
    ];
    const soubor = historie(...stare);
    const puvodni = readFileSync(soubor);
    const data = nacistCinnosti({}, 10, soubor);
    expect(data).toEqual([
      { ...zaklad, akce: 'vydat', popis: 'Medvídek vydán' },
      { ...zaklad, akce: 'vratit', popis: 'Medvídek vrácen' },
      { ...zaklad, akce: 'vratit', popis: 'Medvídek vrácen' },
      { ...zaklad, akce: 'vydat', popis: 'Medvídek vydán (z nemocničního systému)' },
    ]);
    expect(cinnostiCsv(stare)).toBe(cinnostiCsv([...data].reverse()));
    expect(readFileSync(soubor)).toEqual(puvodni);
  });

  it('zachová naplánování a uzavření návštěvy bez medvídka a přeskočí poškozený řádek', () => {
    const bez = { cas: zaklad.cas, uzivatel: null };
    const soubor = historie(
      { ...bez, akce: 'vydat', popis: 'Naplánovaná návštěva (Ambulance)' },
      null, { ...bez, akce: 'vratit', popis: { dite: 'Anička' } },
      { ...bez, akce: 'vratit', popis: 'Návštěva uzavřena' },
    );
    expect(nacistCinnosti({}, 10, soubor)).toEqual([
      { ...bez, akce: 'vratit', popis: 'Návštěva uzavřena' },
      { ...bez, akce: 'vydat', popis: 'Naplánovaná návštěva' },
    ]);
  });

  it('ponechá údaje o reakci, eskalaci a potvrzení bez umístění a údajů z vyšetření', () => {
    const soubor = historie(
      { ...zaklad, akce: 'jazyk', popis: 'Bruno: jazyk dítěte němčina' },
      { ...zaklad, akce: 'faze', popis: 'Bruno: krok vyšetření odběr (nepotvrzeno)' },
      { ...zaklad, akce: 'jdu_tam', popis: 'Bruno, pokoj Aničky: jde za 5 s (po eskalaci)', reakce_s: 5 },
      { ...zaklad, akce: 'jdu_tam', popis: 'Bruno: upozornění z domova převzato za 0 s', reakce_s: 0 },
      { ...zaklad, akce: 'vyreseno', popis: 'Bruno: upozornění z domova vyřešeno za 70 s (s poznámkou)', reakce_s: 70 },
    );
    const data = nacistCinnosti({}, 10, soubor);
    expect(data.map((z) => z.popis)).toEqual([
      'Upozornění z domova vyřešeno za 70 s (s poznámkou)', 'Upozornění z domova převzato za 0 s',
      'Upozornění převzato za 5 s (po eskalaci)', 'Změna kroku vyšetření (nepotvrzeno)', 'Změněn jazyk medvídka',
    ]);
    expect(cinnostiCsv(data)).toContain(';jdu_tam;Upozornění z domova převzato za 0 s;hugo-07;0\r\n');
  });

  it('rozliší změnu nastavení od jeho hodnot a zachová technické podrobnosti', () => {
    const soubor = historie(...[
      'Bruno: upraveno CHILD_NAME, CHILD_AGE, PROCEDURE, jazyk, poznamka, neznámé pole Anička',
      'Změněno nastavení: vychozi, wifi_profily',
      'Změněn klíč WIFI_PASS_NAZEV_SITE',
      'Bruno: hlasitost 40 %',
    ].map((popis) => ({ ...zaklad, akce: 'nastaveni_zmeneno', popis })));
    const data = nacistCinnosti({}, 10, soubor);
    expect(data.map((z) => z.popis)).toEqual([
      'Bruno: hlasitost 40 %', 'Změněno heslo k Wi-Fi', 'Výchozí nastavení, Profily Wi-Fi',
      'Jméno dítěte, Věk dítěte, Vyšetření, Jazyk, Poznámka, Další nastavení',
    ]);
    expect(cinnostiCsv(data)).not.toMatch(/CHILD|PROCEDURE|Anička|NAZEV_SITE/);
  });
});

describe('CSV záznamu činností', () => {
  it.each(['=', '+', '-', '@', '  =', '\uFEFF\u200B+', '\t@', '＝'])('text začínající %j zůstane textem', (zacatek) => {
    const text = zacatek + '1';
    const z: ZaznamCinnosti = { ...zaklad, uzivatel: { ...kdo, jmeno: text }, akce: 'nastaveni_zmeneno', popis: text, zarizeni: text };
    expect(cinnostiCsv([z])).toBe(hlavicka + `${zaklad.cas};'${text};nastaveni_zmeneno;'${text};'${text};\r\n`);
    expect(z.uzivatel?.jmeno).toBe(text);
  });

  it('zachová středníky, uvozovky, nové řádky a kód akce', () => {
    const z: ZaznamCinnosti = { ...zaklad, akce: 'nastaveni_zmeneno', popis: 'Změna "A";\n=B' };
    expect(cinnostiCsv([z])).toBe(hlavicka + `${zaklad.cas};Zkušební sestra;nastaveni_zmeneno;"Změna ""A"";\n=B";hugo-07;\r\n`);
  });
});
