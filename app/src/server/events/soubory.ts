/**
 * Soubory fáze 2. Zápisy jsou synchronní: pořadí řádků zůstane, jak přišly, a duplicitní dávka
 * nemůže proklouznout mezi kontrolou a zápisem.
 */
import fs from 'node:fs';
import path from 'node:path';
import { timingSafeEqual, createHash } from 'node:crypto';

export function pridejRadek(soubor: string, zaznam: unknown): void {
  fs.mkdirSync(path.dirname(soubor), { recursive: true });
  const fd = fs.openSync(soubor, 'a+', 0o600);
  try {
    // Po pádu uprostřed zápisu zůstane useknutý řádek; nový záznam se na něj nesmí nalepit.
    const { size } = fs.fstatSync(fd);
    const konec = Buffer.alloc(1);
    if (size) fs.readSync(fd, konec, 0, 1, size - 1);
    fs.writeSync(fd, `${size && konec[0] !== 0x0a ? '\n' : ''}${JSON.stringify(zaznam)}\n`);
  } finally {
    fs.closeSync(fd);
  }
}

export function nactiText(soubor: string): string {
  try {
    return fs.readFileSync(soubor, 'utf8');
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw e;
  }
}

/** Poškozené řádky (useknutý zápis) se přeskočí. */
export function nactiRadky(soubor: string): unknown[] {
  return nactiText(soubor).split('\n').flatMap((radek) => {
    if (!radek.trim()) return [];
    try { return [JSON.parse(radek) as unknown]; } catch { return []; }
  });
}

export function zapisAtomicky(soubor: string, obsah: string): void {
  fs.mkdirSync(path.dirname(soubor), { recursive: true });
  const docasny = `${soubor}.${process.pid}.tmp`;
  fs.writeFileSync(docasny, obsah, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(docasny, soubor);
}

export const jakoRadky = (zaznamy: unknown[]) => zaznamy.map((z) => `${JSON.stringify(z)}\n`).join('');

export function vypisSlozku(slozka: string): string[] {
  try {
    return fs.readdirSync(slozka).sort();
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw e;
  }
}

export const JE_DEN = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD v místním čase počítače (nemocnice). */
export function denZ(cas: Date | number | string): string {
  const d = new Date(cas);
  const dve = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dve(d.getMonth() + 1)}-${dve(d.getDate())}`;
}

/** Porovnání tajemství v konstantním čase (i pro různé délky). Prázdné tajemství nesedí nikdy. */
export function stejneTajemstvi(zadane: string, spravne: string): boolean {
  const hash = (s: string) => createHash('sha256').update(s).digest();
  return timingSafeEqual(hash(zadane), hash(spravne)) && spravne !== '';
}
