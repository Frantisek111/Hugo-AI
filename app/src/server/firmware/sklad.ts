import { createHash } from 'node:crypto';
import fs, { type BigIntStats } from 'node:fs';
import path from 'node:path';
import type { FirmwareSoubor } from '../../shared/udalosti.js';
import { StorageError } from '../storage/index.js';

export const MAX_VELIKOST = 3 * 1024 * 1024;
export type UlozenyFirmware = FirmwareSoubor & { sha256: string };

// Seznam nemá pro každý požadavek načítat neomezené množství dat. Nejvýše 16 × 3 MiB.
const MAX_OBRAZU = 16;
const MAX_POLOZEK = 128;
const ESP_MAGIC = 0xe9;
const PLATNY = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\.bin$/;
const REZERVOVANE_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const ZAPIS = '.zapis';
const NENALEZEN = 'Soubor s firmwarem nebyl nalezen.';
const ZMENA = 'Soubor s firmwarem se změnil. Obnovte seznam a ověřte vybranou verzi.';
const OBSAZENO = 'Soubor s tímto názvem už ve skladu je. Zvolte jiný název.';
const PLNO = 'Sklad firmwaru je plný. Uvolněte místo nebo požádejte správce o kontrolu složky.';
const KONTROLA = 'Zápis do skladu firmwaru není dokončený. Pokud potíže trvají, požádejte správce o kontrolu složky .zapis.';

function platnyNazev(nazev: string): boolean {
  return typeof nazev === 'string' && PLATNY.test(nazev) && !REZERVOVANE_WINDOWS.test(nazev);
}

/** Cestu z prohlížeče odstraníme jen při nahrávání. Při čtení i mazání vyžadujeme přesný název. */
function bezpecnyNazev(hlavicka: unknown): string {
  const chyba = new StorageError(400, 'Vyberte soubor s příponou .bin.');
  if (typeof hlavicka !== 'string' || hlavicka.length > 4096) throw chyba;
  let nazev: string;
  try { nazev = decodeURIComponent(hlavicka); } catch { throw chyba; }
  if (!/\.bin$/i.test(nazev) || /[\0\r\n]/.test(nazev)) throw chyba;
  const zaklad = nazev.split(/[/\\]/).pop()!.slice(0, -4)
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-')
    .replace(/^[.-]+/, '').slice(0, 60).replace(/[.-]+$/, '');
  const soubor = `${zaklad}.bin`;
  if (!platnyNazev(soubor)) throw chyba;
  return soubor;
}

function popis(soubor: string, data: Buffer, stav: BigIntStats): UlozenyFirmware {
  return {
    soubor, velikost: data.length, nahrano: stav.mtime.toISOString(),
    sha256: createHash('sha256').update(data).digest('hex'),
    md5: createHash('md5').update(data).digest('hex'), // Pole staršího protokolu medvídka.
  };
}

function kod(e: unknown): string | undefined { return (e as NodeJS.ErrnoException)?.code; }

/** Prohlížeči nikdy neposíláme výjimku se systémovou cestou. */
function proved<T>(akce: () => T): T {
  try { return akce(); }
  catch (e) {
    if (e instanceof StorageError) throw e;
    if (kod(e) === 'ENOENT') throw new StorageError(404, NENALEZEN);
    if (kod(e) === 'EEXIST') throw new StorageError(409, OBSAZENO);
    if (kod(e) === 'ENOSPC') throw new StorageError(507, 'Na disku není dost místa pro firmware.');
    throw new StorageError(500, 'Nelze pracovat se skladem firmwaru. Zkontrolujte přístup ke složce a podporu pevných odkazů.');
  }
}

/** Neotevíráme adresáře, odkazy, zařízení ani roury. Pevný odkaz by mohl vést i mimo sklad. */
function vhodny(stav: BigIntStats): boolean {
  return stav.isFile() && stav.nlink === 1n && stav.size > 0n && stav.size <= BigInt(MAX_VELIKOST);
}

function stejny(a: BigIntStats, b: BigIntStats): boolean {
  return vhodny(b) && a.dev === b.dev && a.ino === b.ino && a.size === b.size
    && a.mtimeNs === b.mtimeNs && a.ctimeNs === b.ctimeNs;
}

/** I při změně délky za běhu čteme nanejvýš původní počet bajtů ze stejného otevřeného souboru. */
function nacist(cesta: string, soubor: string) {
  const stav = fs.lstatSync(cesta, { bigint: true, throwIfNoEntry: false });
  if (!stav || !vhodny(stav)) return null;
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const fd = fs.openSync(cesta, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  try {
    if (!stejny(stav, fs.fstatSync(fd, { bigint: true }))) throw new StorageError(409, ZMENA);
    const data = Buffer.alloc(Number(stav.size));
    let n = 0;
    while (n < data.length) {
      const delka = fs.readSync(fd, data, n, data.length - n, n);
      if (!delka) throw new StorageError(409, ZMENA);
      n += delka;
    }
    if (!stejny(stav, fs.fstatSync(fd, { bigint: true })) || !stejny(stav, fs.lstatSync(cesta, { bigint: true }))) {
      throw new StorageError(409, ZMENA);
    }
    return data[0] === ESP_MAGIC ? { soubor: popis(soubor, data, stav), data } : null;
  } finally { fs.closeSync(fd); }
}

/**
 * Místní úložiště pod správou jediného účtu Centra. Nadřazené složky musí správce chránit
 * před cizím zápisem i přejmenováním. Odkazy v cestě včetně samotné složky odmítáme.
 */
export class SkladFirmwaru {
  private readonly slozka: string;

  constructor(slozka: string) {
    if (!slozka || typeof slozka !== 'string') throw new StorageError(500, 'Chybí cesta ke skladu firmwaru.');
    this.slozka = path.resolve(slozka);
    if (this.slozka === path.parse(this.slozka).root) throw new StorageError(500, 'Zvolte samostatnou složku pro firmware.');
  }

  private priprav(vytvorit: boolean): boolean {
    let cesta = path.parse(this.slozka).root;
    for (const cast of this.slozka.slice(cesta.length).split(path.sep)) {
      cesta = path.join(cesta, cast);
      let stav = fs.lstatSync(cesta, { throwIfNoEntry: false });
      if (!stav && vytvorit) {
        fs.mkdirSync(cesta, { mode: 0o700 });
        stav = fs.lstatSync(cesta);
      }
      if (!stav) return false;
      if (!stav.isDirectory()) throw new StorageError(409, 'Sklad firmwaru musí být složka bez odkazů.');
    }
    return true;
  }

  private nazvy() {
    const dir = fs.opendirSync(this.slozka);
    const nazvy: string[] = [];
    let pocet = 0;
    try {
      for (let p = dir.readSync(); p; p = dir.readSync()) {
        if (p.name === ZAPIS) continue;
        if (++pocet > MAX_POLOZEK) throw new StorageError(409, PLNO);
        if (/\.bin$/i.test(p.name)) nazvy.push(p.name);
      }
    } finally { dir.closeSync(); }
    return { nazvy, pocet };
  }

  seznam(): UlozenyFirmware[] {
    return proved(() => {
      if (!this.priprav(false)) return [];
      const { nazvy } = this.nazvy();
      if (nazvy.length > MAX_OBRAZU) throw new StorageError(409, PLNO);
      const vysledek: UlozenyFirmware[] = [];
      for (const soubor of nazvy) {
        if (!platnyNazev(soubor)) continue;
        const zaznam = nacist(path.join(this.slozka, soubor), soubor);
        if (zaznam) vysledek.push(zaznam.soubor);
      }
      return vysledek.sort((a, b) => b.nahrano.localeCompare(a.nahrano) || a.soubor.localeCompare(b.soubor));
    });
  }

  /** Vlastní prázdná složka pro jeden zápis. Po pádu nic z rozpracovaného zápisu automaticky nemažeme. */
  private zapsat<T>(vytvorit: boolean, operace: (pracovni: string) => T): T {
    return proved(() => {
      if (!this.priprav(vytvorit)) throw new StorageError(404, NENALEZEN);
      const pracovni = path.join(this.slozka, ZAPIS);
      try { fs.mkdirSync(pracovni, { mode: 0o700 }); }
      catch (e) {
        if (kod(e) === 'EEXIST') throw new StorageError(409, KONTROLA);
        throw e;
      }
      try { return operace(pracovni); }
      finally {
        try { fs.rmdirSync(pracovni); }
        catch { throw new StorageError(409, KONTROLA); }
      }
    });
  }

  nahrat(hlavicka: unknown, data: unknown): UlozenyFirmware {
    const soubor = bezpecnyNazev(hlavicka);
    if (!Buffer.isBuffer(data) || !data.length) throw new StorageError(400, 'Soubor je prázdný.');
    if (data.length > MAX_VELIKOST) throw new StorageError(413, 'Soubor je větší než 3 MB.');
    if (data[0] !== ESP_MAGIC) throw new StorageError(400, 'Tohle není firmware pro medvídka. Nahrajte soubor .bin vytvořený v Arduino IDE.');
    return this.zapsat(true, (pracovni) => {
      const { nazvy, pocet } = this.nazvy();
      if (nazvy.some((n) => n.toLowerCase() === soubor.toLowerCase())) throw new StorageError(409, OBSAZENO);
      if (pocet >= MAX_POLOZEK || nazvy.length >= MAX_OBRAZU) throw new StorageError(409, PLNO);
      const docasny = path.join(pracovni, 'obraz.tmp');
      const fd = fs.openSync(docasny, 'wx', 0o600);
      try {
        try {
          fs.writeFileSync(fd, data);
          fs.fsyncSync(fd);
          if (fs.fstatSync(fd).size !== data.length) throw new StorageError(500, 'Firmware se neuložil celý.');
        } finally { fs.closeSync(fd); }
        // Na rozdíl od rename pevný odkaz nikdy nepřepíše cizí soubor vzniklý mezitím.
        fs.linkSync(docasny, path.join(this.slozka, soubor));
      } finally { fs.unlinkSync(docasny); }
      const ulozeny = nacist(path.join(this.slozka, soubor), soubor);
      if (!ulozeny?.data.equals(data)) throw new StorageError(409, ZMENA);
      return ulozeny.soubor;
    });
  }

  overit(soubor: string, sha256: string): { soubor: UlozenyFirmware; data: Buffer } {
    return proved(() => {
      if (!platnyNazev(soubor) || !this.priprav(false)) throw new StorageError(404, NENALEZEN);
      if (typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) throw new StorageError(400, 'Vyberte platnou verzi firmwaru.');
      if (!this.nazvy().nazvy.includes(soubor)) throw new StorageError(404, NENALEZEN);
      const stav = nacist(path.join(this.slozka, soubor), soubor);
      if (!stav || stav.soubor.sha256 !== sha256) throw new StorageError(409, ZMENA);
      return stav;
    });
  }

  smazat(soubor: string, sha256: string): void {
    this.zapsat(false, (pracovni) => {
      this.overit(soubor, sha256);
      const cesta = path.join(this.slozka, soubor);
      const odlozeny = path.join(pracovni, soubor);
      // Mezi kontrolou a přesunem se mohl pod stejným názvem objevit jiný soubor.
      // Mažeme pouze z neveřejné pracovní složky a až po kontrole skutečně přesunutých bajtů.
      fs.renameSync(cesta, odlozeny);
      try {
        if (nacist(odlozeny, soubor)?.soubor.sha256 !== sha256) throw new StorageError(409, ZMENA);
        fs.unlinkSync(odlozeny);
      } catch (e) {
        // Pokud už někdo původní jméno obsadil, ponecháme obě verze k ruční kontrole.
        fs.linkSync(odlozeny, cesta);
        fs.unlinkSync(odlozeny);
        throw e;
      }
    });
  }
}
