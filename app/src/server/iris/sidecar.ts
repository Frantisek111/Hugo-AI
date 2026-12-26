/** Jeden soukromý proces Pythonu pro SQL do IRIS. Každý požadavek odešleme nejvýše jednou. */
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { APP_DIR } from '../paths.js';
import type { IrisConfig } from './config.js';

export interface SqlVysledek { sloupce: string[]; radky: unknown[][] }

export class SqlChyba extends Error {}

const SKRIPT = path.join(APP_DIR, 'sidecar', 'iris_sql.py');
const MAX_TELO = 2_000_000; // bajty UTF-8 bez koncového LF, stejné jako v iris_sql.py
const LIMIT_MS = 20_000; // včetně čekání ve frontě a spuštění Pythonu
const SELHANI = 'Místní služba IRIS nemohla dokončit dotaz SQL.';
const NEJISTE = 'Místní služba IRIS neodpověděla správně. Výsledek dotazu není známý.';

interface Dotaz {
  id: number;
  data: Buffer;
  doKdy: number;
  hotovo: (data: SqlVysledek) => void;
  chyba: (chyba: SqlChyba) => void;
}

interface Pracovnik {
  proces: ChildProcessByStdio<Writable, Readable, null>;
  fronta: Dotaz[];
  casovac?: ReturnType<typeof setTimeout>;
  odpoved: Buffer;
  delka: number;
}

function overOdpoved(data: Buffer, id: number): SqlVysledek | SqlChyba {
  const r = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(data));
  if (r?.id !== id) throw new SqlChyba(NEJISTE);
  if (r.ok === false) return new SqlChyba(r.kod === -201 ? 'Tabulka již existuje.' : SELHANI);
  if (r.ok !== true || !Array.isArray(r.sloupce) || !r.sloupce.every((s: unknown) => typeof s === 'string')
    || !Array.isArray(r.radky) || !r.radky.every((radek: unknown) => Array.isArray(radek)
      && radek.length === r.sloupce.length && radek.every((v) =>
        v === null || typeof v === 'string' || typeof v === 'boolean' || Number.isFinite(v)))) {
    throw new SqlChyba(NEJISTE);
  }
  return { sloupce: r.sloupce, radky: r.radky };
}

export class IrisSql {
  private pracovnik?: Pracovnik;
  private cislo = 0;

  constructor(private readonly cfg: () => IrisConfig, private readonly python = process.env.HUGO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')) {}

  private spustit(): Pracovnik {
    const c = this.cfg();
    const proces = spawn(this.python, [SKRIPT], {
      env: {
        ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
          /^(PATH|SYSTEMROOT|WINDIR|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|LANG|VIRTUAL_ENV)$/i.test(k))),
        PYTHONUTF8: '1',
        IRIS_SQL_HOST: c.sqlHost, IRIS_SQL_PORT: String(c.sqlPort), IRIS_NAMESPACE: c.namespace, IRIS_USER: c.user, IRIS_PASS: c.pass,
      },
      stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true,
    });
    const p: Pracovnik = { proces, fronta: [], odpoved: Buffer.allocUnsafe(MAX_TELO), delka: 0 };
    this.pracovnik = p;
    const konec = () => this.ukoncit(p, NEJISTE);
    proces.on('error', konec);
    proces.once('exit', konec);
    proces.once('close', konec);
    proces.stdin.on('error', konec);
    proces.stdin.once('close', konec);
    proces.stdout.on('error', konec);
    proces.stdout.once('close', konec);
    proces.stdout.once('end', konec);
    proces.stdout.on('data', (data: Buffer) => this.prijmout(p, data));
    return p;
  }

  private odeslat(p: Pracovnik): void {
    const d = p.fronta[0];
    if (!d) return;
    const zbyva = d.doKdy - performance.now();
    const vyprselo = () => this.ukoncit(p, 'Čas pro dotaz SQL vypršel. Výsledek dotazu není známý.');
    if (zbyva <= 0) return vyprselo();
    p.casovac = setTimeout(vyprselo, Math.ceil(zbyva));
    try {
      p.proces.stdin.write(d.data);
    } catch {
      this.ukoncit(p, NEJISTE);
    }
  }

  private prijmout(p: Pracovnik, data: Buffer): void {
    if (p !== this.pracovnik) return;
    const d = p.fronta[0];
    const lf = data.indexOf(10);
    const delka = lf < 0 ? data.length : lf;
    // Dokud nepřijde celá odpověď, další dotaz neodešel. Jakákoli data za LF jsou chyba.
    if (!d || performance.now() >= d.doKdy || p.delka + delka > MAX_TELO || (lf >= 0 && lf !== data.length - 1)) {
      return this.ukoncit(p, NEJISTE);
    }
    data.copy(p.odpoved, p.delka, 0, delka);
    p.delka += delka;
    if (lf < 0) return;
    let vysledek: SqlVysledek | SqlChyba;
    try {
      vysledek = overOdpoved(p.odpoved.subarray(0, p.delka), d.id);
    } catch {
      return this.ukoncit(p, NEJISTE);
    }
    clearTimeout(p.casovac);
    p.odpoved.fill(0, 0, p.delka);
    p.delka = 0;
    p.fronta.shift();
    if (vysledek instanceof SqlChyba) d.chyba(vysledek);
    else d.hotovo(vysledek);
    this.odeslat(p);
  }

  async sql(dotaz: string, parametry: unknown[] = []): Promise<SqlVysledek> {
    const doKdy = performance.now() + LIMIT_MS;
    const id = ++this.cislo;
    let data: Buffer;
    try {
      if (!dotaz.trim() || !Array.isArray(parametry)) throw new SqlChyba(SELHANI);
      const text = JSON.stringify({ id, sql: dotaz, params: parametry }, (_, v) => {
        // JSON by tyto hodnoty tiše změnil na NULL i v zápisu.
        if (v === undefined || (typeof v === 'number' && !Number.isFinite(v))) throw new SqlChyba(SELHANI);
        return v;
      });
      data = Buffer.from(text + '\n');
    } catch {
      throw new SqlChyba(SELHANI);
    }
    if (data.length > MAX_TELO + 1) throw new SqlChyba('Požadavek SQL je příliš velký.');
    let p: Pracovnik;
    try {
      p = this.pracovnik ?? this.spustit();
    } catch {
      throw new SqlChyba('Místní službu IRIS se nepodařilo spustit.');
    }
    if (p.fronta.length >= 32 || p.fronta.reduce((n, d) => n + d.data.length, data.length) > 4_000_000) {
      throw new SqlChyba('Fronta požadavků SQL je plná.');
    }
    return new Promise((hotovo, chyba) => {
      p.fronta.push({ id, data, doKdy, hotovo, chyba });
      if (p.fronta.length === 1) this.odeslat(p);
    });
  }

  private ukoncit(p: Pracovnik, zprava: string, klidne = false): void {
    if (p !== this.pracovnik) return;
    this.pracovnik = undefined;
    clearTimeout(p.casovac);
    for (const d of p.fronta.splice(0)) d.chyba(new SqlChyba(zprava));
    const proces = p.proces;
    const ukoncit = () => {
      if (proces.exitCode === null && proces.signalCode === null) proces.kill('SIGKILL');
    };
    if (!klidne) return ukoncit();
    // EOF umožní Pythonu zavřít spojení. Zablokovaný ovladač nesmí zdržet vypnutí.
    const limit = setTimeout(ukoncit, 1_000);
    limit.unref();
    proces.once('close', () => clearTimeout(limit));
    proces.stdin.end();
  }

  zastavit(): void {
    if (this.pracovnik) this.ukoncit(this.pracovnik, 'Místní služba IRIS byla zastavena.', true);
  }
}
