import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const stranky = ['index.html', 'mobile-v2/web/index.html'];
const pevne = [...stranky, 'favicon.svg', 'hugo-logo.svg', 'hugo-logo-dark.svg'];
// Stejné názvy jako v souborPro ve web.ts. Do jiných složek ani souborů nesaháme.
const souborWebu = /^[a-zA-Z0-9_-]+\.(?:js|css|woff2?|svg)$/;
const maxPolozek = 1024;
const maxSoupis = 512 * 1024;
const maxSoubor = 16 * 1024 * 1024;
const maxCelkem = 64 * 1024 * 1024;

// Zvyšujeme při nekompatibilní změně rozhraní mezi webem a Centrem.
const verze = 3;
type Polozka = { cesta: string; bajtu: number; sha256: string };
type Vydani = { verze: typeof verze; soubory: Polozka[] };
export type OverenyWeb = { readonly soubor: (jmeno: string) => Buffer | undefined };

function over(plati: boolean): asserts plati {
  if (!plati) throw new Error('Neúplné sestavení webu Centra.');
}

function cestyWebu(dist: string) {
  over(!/^[\\/]{2}/.test(dist));
  // Každou část cesty prověříme před vstupem do ní, včetně spojení složek ve Windows.
  for (const slozka of ['', 'mobile-v2', 'mobile-v2/web', 'assets']) {
    over(fs.lstatSync(path.join(dist, slozka)).isDirectory());
  }
  const cesty = [...pevne];
  const adresar = fs.opendirSync(path.join(dist, 'assets'));
  try {
    for (let soubor = adresar.readSync(); soubor; soubor = adresar.readSync()) {
      over(cesty.length < maxPolozek && soubor.isFile() && soubor.name.length <= 255 && souborWebu.test(soubor.name));
      cesty.push('assets/' + soubor.name);
    }
  } finally {
    adresar.closeSync();
  }
  over(cesty.some((c) => c.endsWith('.js')) && cesty.some((c) => c.endsWith('.css')));
  return cesty.sort();
}

function obsah(dist: string, cesta: string, limit: number) {
  const jmeno = path.join(dist, cesta);
  const stav = fs.lstatSync(jmeno);
  over(stav.isFile() && stav.nlink === 1 && stav.size > 0 && stav.size <= limit);
  const fd = fs.openSync(jmeno, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0));
  try {
    const ted = fs.fstatSync(fd);
    over(ted.isFile() && ted.dev === stav.dev && ted.ino === stav.ino && ted.size === stav.size);
    // Ani při souběžné změně souboru nenačteme víc než ověřenou délku a jeden bajt.
    const data = Buffer.alloc(stav.size + 1);
    let n = 0;
    while (n < data.length) {
      const pocet = fs.readSync(fd, data, n, data.length - n, null);
      if (!pocet) break;
      n += pocet;
    }
    over(n === stav.size);
    return data.subarray(0, n);
  } finally {
    fs.closeSync(fd);
  }
}

function* otisky(dist: string, cesty: string[]) {
  let zbyva = maxCelkem;
  for (const cesta of cesty) {
    const data = obsah(dist, cesta, Math.min(zbyva, maxSoubor));
    zbyva -= data.length;
    const polozka = { cesta, bajtu: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    yield { polozka, data };
  }
}

/** Volá pouze Vite po zápisu obou stránek, všech částí sestavení i veřejných obrázků. */
export function sestavitVydani(dist: string, vystupy: string[]): Vydani {
  over(stranky.every((c) => vystupy.includes(c)));
  const cesty = cestyWebu(dist);
  const vytvorene = new Set(vystupy.filter((c) => c.startsWith('assets/')));
  over(vytvorene.size === cesty.length - pevne.length);
  over(cesty.every((c) => !c.startsWith('assets/') || vytvorene.has(c)));
  return { verze, soubory: Array.from(otisky(dist, cesty), ({ polozka }) => polozka) };
}

export function nacistVydani(dist: string): OverenyWeb | null {
  try {
    const cesty = cestyWebu(dist);
    const vydani: Vydani = JSON.parse(obsah(dist, 'vydani.json', maxSoupis).toString('utf8'));
    over(vydani?.verze === verze && Object.keys(vydani).length === 2);
    over(Array.isArray(vydani.soubory) && vydani.soubory.length === cesty.length);
    // Údaje z JSON slouží jen k porovnání. Žádnou cestu ze soupisu neotevíráme.
    const seznam = new Map<string, Polozka>();
    for (const s of vydani.soubory) {
      over(typeof s?.cesta === 'string' && !seznam.has(s.cesta) && Object.keys(s).length === 3);
      over(Number.isSafeInteger(s.bajtu) && s.bajtu > 0 && s.bajtu <= maxSoubor);
      over(typeof s.sha256 === 'string' && /^[a-f0-9]{64}$/.test(s.sha256));
      seznam.set(s.cesta, s);
    }
    over(cesty.every((c) => seznam.has(c)));
    // Uchováme právě ty bajty, ze kterých vznikl otisk. Další čtení by mohlo vrátit jiné vydání.
    const soubory = new Map<string, Buffer>();
    for (const { polozka, data } of otisky(dist, cesty)) {
      const zaznam = seznam.get(polozka.cesta)!;
      over(zaznam.bajtu === polozka.bajtu && zaznam.sha256 === polozka.sha256);
      soubory.set(polozka.cesta, data);
    }
    return Object.freeze({
      soubor(jmeno: string) {
        const data = soubory.get(jmeno);
        return data && Buffer.from(data);
      },
    });
  } catch {
    // Chyby souborového systému a parseru mohou obsahovat neveřejné cesty nebo hodnoty.
    return null;
  }
}
