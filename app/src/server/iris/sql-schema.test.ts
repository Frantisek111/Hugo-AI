/**
 * Pojistka: SQL schéma v IRIS je HUGO. `MAX` je v IRIS SQL rezervované slovo (funkce MAX()) – `CREATE TABLE MAX.Pamet`
 * selhalo se SQLCODE -1 a vektorové hledání nefungovalo. Test projde zdrojáky serveru a selže, když SQL použije schéma MAX.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SERVER = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SQL_SCHEMA_MAX = /\b(?:CREATE\s+TABLE|INSERT\s+INTO|FROM|UPDATE|JOIN|DELETE\s+FROM)\s+MAX\.[A-Za-z_]/i;

function soubory(slozka: string): string[] {
  return fs.readdirSync(slozka, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(slozka, e.name);
    if (e.isDirectory()) return soubory(p);
    return e.isFile() && /\.(ts|mjs|py)$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

describe('IRIS SQL schéma', () => {
  it('žádný SQL dotaz nepoužívá schéma MAX (rezervované slovo), vektorová paměť je v HUGO.Pamet', () => {
    const vadne = soubory(SERVER).filter((f) => SQL_SCHEMA_MAX.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(SERVER, f));
    expect(vadne).toEqual([]);
    expect(fs.readFileSync(path.join(SERVER, 'iris', 'vektory.ts'), 'utf8')).toMatch(/CREATE TABLE HUGO\.Pamet/);
  });

  it('kontrola sama funguje (zachytí MAX. ve všech druzích dotazů)', () => {
    for (const sql of ['CREATE TABLE MAX.Pamet (ID INT)', 'INSERT INTO MAX.Pamet VALUES (1)', 'SELECT 1 FROM MAX.Pamet', 'select count(*) from max.pamet']) {
      expect(SQL_SCHEMA_MAX.test(sql)).toBe(true);
    }
    expect(SQL_SCHEMA_MAX.test('SELECT MAX(Skore) FROM HUGO.Pamet')).toBe(false);
  });
});
