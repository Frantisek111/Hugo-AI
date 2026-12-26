/**
 * Prostředí pro Playwright E2E: vlastní dočasná data (nikdy skutečná data oddělení), prázdný .env (žádné klíče,
 * žádné volání Clauda ani ElevenLabs), vlastní místní porty (viz porty.mjs) a jeden simulovaný medvídek.
 * Spouští ho playwright.config.ts (webServer); při ukončení zabije celý strom procesů.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PORTY, overitPorty } from './porty.mjs';

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
await overitPorty(PORTY);

// V jednom počítači může běžet víc testů najednou. Uklidíme jen vlastní složku.
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-e2e-'));
const vzor = fs.readFileSync(path.join(APP, 'data', 'nastaveni.example.yaml'), 'utf8');
// port brány pro medvídky: jen první „port: 3001“ (sekce brana)
fs.writeFileSync(path.join(data, 'nastaveni.yaml'), vzor.replace(/(\n\s+port:\s*)3001\b/, `$1${PORTY.brana}`));
fs.writeFileSync(path.join(data, '.env'), '# E2E: bez klíčů\n');

const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
    /^(path|home|userprofile|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|tz|ci|localappdata|appdata)$/i.test(k))),
  DOTENV_CONFIG_PATH: path.join(data, '.env'),
  HUGO_LOCAL_ONLY: '1',
  RODIC_URL: `http://127.0.0.1:${PORTY.brana}`,
  HUGO_DATA_DIR: data,
  HUGO_ENV_FILE: path.join(data, '.env'),
  HUGO_API_PORT: String(PORTY.api),
  HUGO_MOBIL: '',
  ANTHROPIC_API_KEY: '',
  ELEVENLABS_API_KEY: '',
};
const tsx = path.join(APP, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const vite = path.join(APP, 'node_modules', 'vite', 'bin', 'vite.js');
const deti = [];
const spust = (jmeno, args, zpozdeni = 0) => setTimeout(() => {
  const p = spawn(process.execPath, args, { cwd: APP, env, stdio: ['ignore', 'pipe', 'pipe'] });
  const radek = (b) => { for (const r of String(b).split(/\r?\n/)) if (r.trim()) console.log(`[${jmeno}] ${r}`); };
  p.stdout.on('data', radek);
  p.stderr.on('data', radek);
  p.on('exit', (kod) => { if (!konec) { console.log(`[${jmeno}] skončil (${kod}), končím prostředí`); ukoncit(1); } });
  deti.push(p);
}, zpozdeni);

let konec = false;
function ukoncit(kod = 0) {
  if (konec) return;
  konec = true;
  for (const p of deti) {
    try {
      if (process.platform === 'win32') execFileSync('taskkill', ['/pid', String(p.pid), '/T', '/F'], { stdio: 'ignore' });
      else p.kill('SIGTERM');
    } catch { /* už neběží */ }
  }
  try { fs.rmSync(data, { recursive: true, force: true }); } catch { /* Windows může držet soubor */ }
  process.exit(kod);
}
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => ukoncit(0));
process.on('exit', () => ukoncit(0));

console.log(`E2E data: ${data}`);
spust('api', [tsx, 'src/server/index.ts']);
spust('web', [vite, '--port', String(PORTY.web), '--strictPort', '--host', '127.0.0.1']);
spust('medvidek', [tsx, 'scripts/sim.ts', '--pocet', '1', '--rychlost', '4', '--url', `ws://127.0.0.1:${PORTY.brana}/ws/zarizeni`], 4000);
