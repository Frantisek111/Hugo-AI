import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { zkontrolovatVydani } from './predStartem.js';
import { nacistVydani, sestavitVydani } from './vydani.js';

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
  const { chyby, web } = zkontrolovatVydani(app, dist);
  expect(web).toBeNull();
  expect(chyby).toEqual([expect.stringMatching(/počítač nebo telefon.*npm run build/)]);
  expect(chyby[0]).not.toMatch(/NEVYPISOVAT|assets|Pozdeji|uzivatele/);
}

it('zahrne oba vstupy, odloženou část, styly, písma a obrázky včetně počtu bajtů a otisku', () => {
  const sha256 = createHash('sha256').update('síť').digest('hex');
  expect(vydani).toEqual({ verze: 3, soubory: [...soubory].sort().map((cesta) => ({ cesta, bajtu: 5, sha256 })) });
  const { chyby, web } = zkontrolovatVydani(app, dist);
  expect(chyby).toEqual([]);
  for (const cesta of soubory) expect(web?.soubor(cesta)).toEqual(Buffer.from('síť'));
  soupis({ ...vydani, soubory: vydani.soubory.reverse() });
  expect(zkontrolovatVydani(app, dist).chyby).toEqual([]);
});

it.each([1, 2, 4, '3'])('odmítne verzi %j i při shodě všech velikostí a otisků', (verze) => {
  soupis({ ...vydani, verze });
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  expect(otevrit.mock.calls.map(([cil]) => cil)).toEqual([soubor('vydani.json')]);
});

it('otevře každý soubor právě jednou a při dalších požadavcích nepoužije disk', () => {
  const otevrit = vi.spyOn(fs, 'openSync');
  const cist = vi.spyOn(fs, 'readFileSync');
  const web = nacistVydani(dist);
  const stav = vi.spyOn(fs, 'lstatSync');
  for (const cesta of soubory) {
    expect(web?.soubor(cesta)).toEqual(Buffer.from('síť'));
    expect(web?.soubor(cesta)).toEqual(Buffer.from('síť'));
  }
  for (const cesta of ['vydani.json', 'assets/nove.js', '/index.html', '../index.html', 'toString', '__proto__']) {
    expect(web?.soubor(cesta)).toBeUndefined();
  }
  expect(otevrit.mock.calls.map(([cil]) => cil).sort()).toEqual([...soubory, 'vydani.json'].map(soubor).sort());
  expect(cist).not.toHaveBeenCalled();
  expect(stav).not.toHaveBeenCalled();
});

it('zachová ověřené bajty i po přepsání vrácené kopie a po výměně celého vydání', () => {
  const cesta = 'assets/pismo.woff2';
  const puvodni = Buffer.from([0, 255, 128, 1, 0]);
  fs.writeFileSync(soubor(cesta), puvodni);
  soupis(sestavitVydani(dist, vystupy));
  const prvni = nacistVydani(dist);
  const kopie = prvni?.soubor(cesta);
  expect(kopie).toEqual(puvodni);
  kopie?.fill(0);
  expect(prvni?.soubor(cesta)).toEqual(puvodni);

  fs.writeFileSync(soubor(cesta), 'abcde');
  const nova = 'assets/nove.js';
  fs.writeFileSync(soubor(nova), 'nový');
  soupis(sestavitVydani(dist, [...vystupy, nova]));
  const druhe = nacistVydani(dist);
  fs.renameSync(dist, path.join(app, 'odlozene'));
  expect(prvni?.soubor(cesta)).toEqual(puvodni);
  expect(prvni?.soubor(nova)).toBeUndefined();
  expect(druhe?.soubor(cesta)).toEqual(Buffer.from('abcde'));
  expect(druhe?.soubor(nova)).toEqual(Buffer.from('nový'));
});

it('při chybě poslední položky nevrátí část vydání ani nepřepíše dřívější soubory', () => {
  const prvni = nacistVydani(dist);
  const zacatek = vydani.soubory[0].cesta;
  fs.writeFileSync(soubor(zacatek), 'abcde');
  soupis(sestavitVydani(dist, vystupy));
  fs.writeFileSync(soubor(vydani.soubory.at(-1)!.cesta), 'abcde');
  expect(nacistVydani(dist)).toBeNull();
  odmitne();
  expect(prvni?.soubor(zacatek)).toEqual(Buffer.from('síť'));
});

it('nepředá spouštěči ani úplný web, pokud chybí povinná součást instalace', () => {
  fs.unlinkSync(path.join(app, 'relay/cesty.json'));
  const { chyby, web } = zkontrolovatVydani(app, dist);
  expect(chyby).toEqual([expect.stringContaining('relay/cesty.json')]);
  expect(web).toBeNull();
});

it.each([
  { cesta: 'vydani.json', limit: 512 * 1024 },
  { cesta: 'assets/centrum-x.js', limit: 16 * 1024 * 1024 },
])('neotevře soubor $cesta přesahující přípustnou velikost', ({ cesta, limit }) => {
  fs.truncateSync(soubor(cesta), limit + 1);
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  expect(otevrit.mock.calls.map(([cil]) => cil)).not.toContain(soubor(cesta));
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
    null, {}, { ...vydani, navic: true }, { ...vydani, soubory: dalsi },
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

it.each(['vydani.json', 'assets/centrum-x.js'])('nečte %s sdílející soubor s jiným umístěním', (cesta) => {
  const cil = soubor(cesta);
  fs.linkSync(cil, path.join(app, soukrome));
  const otevrit = vi.spyOn(fs, 'openSync');
  odmitne();
  if (cesta === 'vydani.json') expect(otevrit).not.toHaveBeenCalled();
  else expect(otevrit.mock.calls.map(([jmeno]) => jmeno)).not.toContain(cil);
});
