/** Skutečná lokální služba nad dočasnými údaji. Žádné klíče, cookies ani soubory nastavení z běžného Centra. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as cekat } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const slozka = fileURLToPath(new URL('../', import.meta.url));
const host = '127.0.0.1';

async function port() {
  const server = createServer();
  server.listen(0, host);
  await once(server, 'listening');
  const cislo = server.address().port;
  await new Promise((ok) => server.close(ok));
  return cislo;
}

export async function spustit(t, navic = {}, { restart, priprav, ukazka = false } = {}) {
  const data = restart?.data ?? await mkdtemp(path.join(tmpdir(), 'hugo-provoz-'));
  // Node spouští t.after v pořadí registrace. Adresář musí existovat až do vypnutí
  // posledního procesu včetně jeho sledování souborů a zápisu při odpojení zařízení.
  const uklid = restart?.uklid ?? new Set();
  if (!restart) t.after(async () => {
    try { await Promise.all([...uklid].map((zavrit) => zavrit())); }
    finally { await rm(data, { force: true, recursive: true }); }
  });
  const brana = restart?.portBrany ?? await port();
  let api = await port();
  while (brana === api) api = await port();
  const env = path.join(data, '.env');
  if (!restart) {
    const vzor = await readFile(path.join(slozka, 'data/nastaveni.example.yaml'), 'utf8');
    assert.match(vzor, /\n\s+port:\s*3001\b/);
    await writeFile(path.join(data, 'nastaveni.yaml'), vzor.replace(/(\n\s+port:\s*)3001\b/, (_, prefix) => prefix + brana));
    await writeFile(env, 'HUGO_DEMO=1\nHUGO_LOCAL_ONLY=1\n');
    await priprav?.(data, env);
  }
  const proces = spawn(process.execPath, ['--import', 'tsx', ukazka ? 'src/server/index.ts' : 'src/server/produkce.ts'], {
    cwd: slozka, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
        /^(path|home|userprofile|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|tz|ci|localappdata|appdata)$/i.test(k))),
      HUGO_API_PORT: String(api), HUGO_DATA_DIR: data, HUGO_ENV_FILE: env, DOTENV_CONFIG_PATH: env, ...navic,
    },
  });
  const konec = once(proces, 'close');
  let log = '';
  for (const proud of [proces.stdout, proces.stderr]) proud.on('data', (b) => { log += b; });
  let zavreno = false;
  const ukoncit = async () => {
    if (zavreno) return;
    if (proces.exitCode === null) proces.kill('SIGTERM');
    const pojistka = setTimeout(() => proces.kill('SIGKILL'), 10_000);
    const [kod, signal] = await konec.finally(() => clearTimeout(pojistka));
    zavreno = true;
    if (process.platform !== 'win32') {
      assert.notEqual(signal, 'SIGKILL');
      if (kod !== null) assert.equal(kod, 0, log);
    }
  };
  uklid.add(ukoncit);
  for (let i = 0; i < 300; i++) {
    if (proces.exitCode !== null || log.includes('HUGO Centrum běží na')) break;
    await cekat(100);
  }
  if (proces.exitCode !== null) { await konec; zavreno = true; }
  return { data, uklid, portBrany: brana, api: 'http://' + host + ':' + api, brana: 'http://' + host + ':' + brana, ukoncit, log: () => log, kod: proces.exitCode };
}
