import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { appendHistory, readHistory } from './history.js';

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'hugo-historie-'));
  file = path.join(dir, 'historie.log');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const skryta = [
  'CHILD_NAME', 'vychozi.CHILD_AGE', 'PROCEDURE', 'jazyk', 'pas', 'profil', 'pamet.0', 'poznamka',
  'umisteni', 'oddeleni', 'fhir_patient', 'navsteva', 'mac', 'VOICE_ID', 'ZOBRAZENI_PREPISU',
  'DEVICE_TOKEN', 'ANTHROPIC_API_KEY', 'WIFI_PASS_SOUKROME', 'wifi_profily', 'upozorneni.ntfy_server',
  'brana.app_url', 'hlas_oddeleni.SOUKROME.voice_id', 'vychozi', 'neznama.hodnota', 'CHILD_NAME.DEFAULT_VOLUME',
];

it('maskuje volný text, údaje dítěte i přístupy na obou stranách změny před zápisem', () => {
  appendHistory([
    ...skryta.map((pole) => ({ zarizeni: 'hugo-01', pole, stara: 'SOUKROME | →\n', nova: '42' })),
    { zarizeni: 'hugo-01', pole: 'DEFAULT_VOLUME', stara: { CHILD_NAME: 'SOUKROME' }, nova: ['SOUKROME'] },
  ], file);
  const text = readFileSync(file, 'utf8');
  expect(text).not.toContain('SOUKROME');
  expect(text.match(/\*\*\* → \*\*\*/g)).toHaveLength(skryta.length + 1);
});

it('chrání také starší záznamy bez přepisu souboru a zachová technické změny', () => {
  const radek = '2026-01-02T03:04:05.000Z | hugo-01 | ';
  const puvodni = [
    ...skryta.map((pole) => radek + pole + ' | SOUKROME → {"pamet":["SOUKROME"]}'),
    radek + 'vychozi.LED_BRIGHTNESS | 20 → 50',
    radek + 'DEFAULT_VOLUME | SOUKROME → 75',
    radek + 'upozorneni.zvuk | true → false',
    'neúplný řádek SOUKROME',
  ].join('\n');
  writeFileSync(file, puvodni);
  const zmeny = readHistory('hugo-01', file);
  expect(zmeny).toHaveLength(skryta.length + 3);
  expect(JSON.stringify(zmeny)).not.toContain('SOUKROME');
  expect(zmeny.slice(0, 3)).toMatchObject([
    { pole: 'upozorneni.zvuk', stara: 'true', nova: 'false' },
    { pole: 'DEFAULT_VOLUME', stara: '***', nova: '75' },
    { pole: 'vychozi.LED_BRIGHTNESS', stara: '20', nova: '50' },
  ]);
  expect(readFileSync(file, 'utf8')).toBe(puvodni);
});

it('vybere až 500 povolených záznamů v původním pořadí od nejnovějšího', () => {
  appendHistory(Array.from({ length: 1_100 }, (_, i) => ({
    zarizeni: i % 2 === 0 ? 'hugo-01' : 'hugo-02', pole: 'DEFAULT_VOLUME', stara: 50, nova: i % 100,
  })), file);
  const zmeny = readHistory(undefined, file, (id) => id === 'hugo-01');
  expect(zmeny).toHaveLength(500);
  expect(zmeny.every((z) => z.zarizeni === 'hugo-01')).toBe(true);
  expect(zmeny[0].nova).toBe('98');
  expect(readHistory('hugo-02', file, (id) => id === 'hugo-01')).toEqual([]);
});
