import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { chybyVydani } from './predStartem.js';
import { sestavitVydani } from './vydani.js';

const vystupy = [
  'index.html', 'mobile-v2/web/index.html', 'assets/centrum-x.js', 'assets/mobil-2.js',
  'assets/Pozdeji_a-3.js', 'assets/styl.css', 'assets/pismo.woff', 'assets/pismo.woff2', 'assets/ikona.svg',
];
const soubory = [...vystupy, 'favicon.svg', 'hugo-logo.svg', 'hugo-logo-dark.svg'];
const soukrome = 'NEVYPISOVAT';
let app: string;
let dist: string;
let vydani: ReturnType<typeof sestavitVydani>;
const soubor = (cesta: string) => path.join(dist, cesta);
const soupis = (data: unknown) => fs.writeFileSync(soubor('vydani.json'), JSON.stringify(data));

beforeEach(() => {
  app = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), soukrome + '-'));
  dist = path.join(app, 'dist');
  for (const cesta of ['relay/cesty.json', 'firmware-ref/config.h.reference', ...soubory.map((c) => 'dist/' + c)]) {
    const cil = path.join(app, cesta);
    fs.mkdirSync(path.dirname(cil), { recursive: true });
    fs.writeFileSync(cil, 'síť');
  }
  vydani = sestavitVydani(dist, vystupy);
  soupis(vydani);
});

afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(app, { recursive: true, force: true, maxRetries: 3 });
});

function odmitne() {
  const chyby = chybyVydani(app, dist);
  expect(chyby).toEqual([expect.stringMatching(/počítač nebo telefon.*npm run build/)]);
  expect(chyby[0]).not.toMatch(/NEVYPISOVAT|assets|Pozdeji|uzivatele/);
}

it('zahrne oba vstupy, odloženou část, styly, písma a obrázky včetně počtu bajtů a otisku', () => {
  const sha256 = createHash('sha256').update('síť').digest('hex');
  expect(vydani).toEqual({ verze: 1, soubory: [...soubory].sort().map((cesta) => ({ cesta, bajtu: 5, sha256 })) });
  expect(chybyVydani(app, dist)).toEqual([]);
  soupis({ ...vydani, soubory: vydani.soubory.reverse() });
  expect(chybyVydani(app, dist)).toEqual([]);
});

it('při sestavení odmítne zbytky jiné verze i chybějící výstup Vite', () => {
  expect(() => sestavitVydani(dist, vystupy.slice(1))).toThrow();
  expect(() => sestavitVydani(dist, [...vystupy, 'assets/chybi.js'])).toThrow();
  fs.writeFileSync(soubor('assets/stary.js'), 'x');
  expect(() => sestavitVydani(dist, vystupy)).toThrow();
  odmitne();
});

it.each([...soubory, 'vydani.json'])('zastaví start, když chybí %s', (jmeno) => {
  fs.unlinkSync(soubor(jmeno));
  odmitne();
});

it('odhalí stejně dlouhou záměnu, prázdný soubor i adresář místo souboru', () => {
  const cil = soubor('assets/Pozdeji_a-3.js');
  fs.writeFileSync(cil, 'abcde');
  odmitne();
  fs.truncateSync(cil);
  odmitne();
  fs.unlinkSync(cil);
  fs.mkdirSync(cil);
  odmitne();
});

it('odmítne porušený soupis, nesprávná pole, opakování i vynechání položky', () => {
  const [prvni, ...dalsi] = vydani.soubory;
  const neplatne = [
    null, dalsi[0], { ...prvni, bajtu: '5' }, { ...prvni, bajtu: 6 }, { ...prvni, bajtu: Number.MAX_SAFE_INTEGER },
    { ...prvni, sha256: prvni.sha256.toUpperCase() }, { ...prvni, navic: soukrome },
  ];
  for (const data of [
    null, {}, { ...vydani, verze: 2 }, { ...vydani, navic: true }, { ...vydani, soubory: dalsi },
    ...neplatne.map((p) => ({ ...vydani, soubory: [p, ...dalsi] })),
  ]) {
    soupis(data);
    odmitne();
  }
  for (const text of ['', '{' + soukrome]) {
    fs.writeFileSync(soubor('vydani.json'), text);
    odmitne();
  }
});

it.each([
  '../data/uzivatele.json', '/NEVYPISOVAT', 'C:\\NEVYPISOVAT.js', '\\\\server\\slozka\\x.js',
  'assets/../index.html', 'assets\\x.js', 'assets/%2e%2e/x.js', 'assets/x.js:stream', 'assets/x.js\0',
])('neotevře cestu uvedenou jen v soupisu – %s', (cesta) => {
  vydani.soubory[0].cesta = cesta;
  soupis(vydani);
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  expect(otevrit.mock.calls.map(([cil]) => cil)).toEqual([soubor('vydani.json')]);
});

it.each(['', 'mobile-v2', 'mobile-v2/web', 'assets'])('nenásleduje odkaz na složku dist/%s', (jmeno) => {
  const venku = path.join(app, soukrome);
  fs.renameSync(soubor(jmeno), venku);
  fs.symlinkSync(venku, soubor(jmeno), 'junction');
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  expect(otevrit).not.toHaveBeenCalled();
});

it('nečte soupis sdílející soubor s jiným umístěním', () => {
  const cil = soubor('vydani.json');
  fs.linkSync(cil, path.join(app, soukrome));
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  expect(otevrit).not.toHaveBeenCalled();
});
