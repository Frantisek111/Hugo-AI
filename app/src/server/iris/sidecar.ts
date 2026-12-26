/**
 * FÁZE 7: SQL do IRIS přes Python sidecar s oficiálním ovladačem intersystems-irispython (app/sidecar/iris_sql.py).
 * Spustí se, až je potřeba; poslouchá jen na 127.0.0.1 s náhodným tokenem. Když spadne, další dotaz ho spustí znovu.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { APP_DIR } from '../paths.js';
import type { IrisConfig } from './config.js';

export interface SqlVysledek { sloupce: string[]; radky: unknown[][] }

export class SqlChyba extends Error {}

const SKRIPT = path.join(APP_DIR, 'sidecar', 'iris_sql.py');
const PORT = 47811;

export class IrisSql {
  private proces: ChildProcess | null = null;
  private start: Promise<void> | null = null;
  private readonly token = randomBytes(24).toString('hex');

  constructor(private readonly cfg: () => IrisConfig, private readonly python = process.env.HUGO_PYTHON || (process.platform === 'win32' ? 'python' : 'python3')) {}

  private spustit(): Promise<void> {
    if (this.start) return this.start;
    this.start = new Promise<void>((hotovo, chyba) => {
      const c = this.cfg();
      const p = spawn(this.python, [SKRIPT], {
        env: {
          ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
            /^(PATH|SYSTEMROOT|WINDIR|HOME|USERPROFILE|LOCALAPPDATA|TEMP|TMP|TMPDIR|LANG|VIRTUAL_ENV)$/i.test(k))),
          PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1',
          HUGO_SIDECAR_PORT: String(PORT), HUGO_SIDECAR_TOKEN: this.token,
          IRIS_SQL_HOST: c.sqlHost, IRIS_SQL_PORT: String(c.sqlPort), IRIS_NAMESPACE: c.namespace, IRIS_USER: c.user, IRIS_PASS: c.pass,
        },
        stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
      });
      this.proces = p;
      const limit = setTimeout(() => {
        p.kill();
        chyba(new SqlChyba('Místní služba IRIS se nespustila včas.'));
      }, 15_000);
      p.stdout?.on('data', (d: Buffer) => { if (String(d).includes('poslouchá')) { clearTimeout(limit); hotovo(); } });
      p.stderr?.on('data', () => { /* stderr může nést text výjimky s daty: nevypisovat */ });
      p.on('error', () => { clearTimeout(limit); chyba(new SqlChyba('Python se nepodařilo spustit (HUGO_PYTHON).')); });
      p.on('exit', (kod) => {
        clearTimeout(limit);
        if (this.proces === p) { this.proces = null; this.start = null; }
        chyba(new SqlChyba(kod === 2 ? 'IRIS sidecar: chybí token.' : 'IRIS sidecar skončil (chybí intersystems-irispython?).'));
      });
    });
    this.start.catch(() => { this.start = null; });
    return this.start;
  }

  async sql(dotaz: string, parametry: unknown[] = []): Promise<SqlVysledek> {
    await this.spustit();
    let odpoved: Response;
    try {
      odpoved = await fetch(`http://127.0.0.1:${PORT}/sql`, {
        method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json', 'X-Hugo-Token': this.token },
        body: JSON.stringify({ sql: dotaz, params: parametry }), signal: AbortSignal.timeout(20_000),
      });
    } catch {
      throw new SqlChyba('IRIS sidecar neodpovídá.');
    }
    const data = await odpoved.json() as { ok: boolean; chyba?: string; sloupce?: string[]; radky?: unknown[][] };
    if (!data.ok) throw new SqlChyba('Místní služba IRIS nemohla dokončit dotaz SQL.');
    return { sloupce: data.sloupce ?? [], radky: data.radky ?? [] };
  }

  zastavit(): void {
    this.proces?.kill();
    this.proces = null;
    this.start = null;
  }
}
