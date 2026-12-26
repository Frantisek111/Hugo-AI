import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { Zive } from './zive.js';

const slozky: string[] = [];
const ted = () => Date.parse('2026-11-28T08:03:21.567Z');

function pripravit() {
  const adresar = mkdtempSync(path.join(tmpdir(), 'hugo-predani-'));
  slozky.push(adresar);
  return path.join(adresar, 'zive.json');
}
afterEach(() => {
  for (const cesta of slozky.splice(0)) rmSync(cesta, { recursive: true, force: true });
});

it('zachová pořadí předání, čas v sekundách a průběh rozhovoru po restartu', () => {
  const soubor = pripravit();
  const z = new Zive(soubor, ted);
  expect(z.seq('hugo-01')).toBe(0);
  z.noveDite('hugo-01');
  z.noveDite('hugo-01', true);
  const po = new Zive(soubor, ted);
  expect(po.seq('hugo-01')).toBe(2);
  expect(po.casNovehoDitete('hugo-01')).toBe(ted() - 567);
  expect(po.dobiha('hugo-01')).toBe(true);
  po.dobehlo('hugo-01');
  expect(new Zive(soubor, ted).dobiha('hugo-01')).toBe(false);
});

it.each(['', '{', '[]', '{"hugo-01":{}}',
  '{"hugo-01":{"nove_dite_seq":1,"nove_dite_cas":"?","dobiha":true}}',
  '{"hugo-01":{"nove_dite_seq":-1,"nove_dite_cas":"2026-11-28T08:03:21.567Z"}}',
])('nepřeskočí poškozenou hranici mezi dvěma dětmi (%#)', (data) => {
  const soubor = pripravit();
  writeFileSync(soubor, data);
  expect(() => new Zive(soubor, ted)).toThrow('Předání medvídků nelze načíst');
  expect(readFileSync(soubor, 'utf8')).toBe(data);
});
