import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { DATA_DIR, ENV_FILE, NASTAVENI_VZOR, NASTAVENI_YAML, ZARIZENI_VZOR, ZARIZENI_YAML } from './paths.js';
import { getSnapshot } from './storage/index.js';

it('první čtení v testu založí pracovní soubory jen v dočasném adresáři', () => {
  expect(dirname(DATA_DIR)).toBe(resolve(tmpdir()));
  expect(basename(DATA_DIR)).toMatch(/^hugo-vitest-/);
  expect(dirname(ENV_FILE)).toBe(DATA_DIR);
  expect(readFileSync(ENV_FILE, 'utf8')).toBe('# Izolované testy Centra\n');
  expect(dirname(NASTAVENI_YAML)).toBe(DATA_DIR);
  expect(dirname(ZARIZENI_YAML)).toBe(DATA_DIR);
  expect(getSnapshot().chybySouboru).toEqual([]);
  expect(readFileSync(NASTAVENI_YAML)).toEqual(readFileSync(NASTAVENI_VZOR));
  expect(readFileSync(ZARIZENI_YAML)).toEqual(readFileSync(ZARIZENI_VZOR));
});
