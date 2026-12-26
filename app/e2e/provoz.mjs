/**
 * Ověření sestaveného Centra. Spusťte po npm run build pomocí node --test e2e/provoz.mjs.
 * Izolovaná složka, dva náhodné porty na zpětné smyčce, žádné skutečné klíče, jména ani síťové služby.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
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

async function spustit(t, navic = {}) {
  const data = await mkdtemp(path.join(tmpdir(), 'hugo-provoz-'));
  t.after(() => rm(data, { force: true, recursive: true }));
  const api = await port();
  let brana = await port();
  while (brana === api) brana = await port();
  const vzor = await readFile(path.join(slozka, 'data/nastaveni.example.yaml'), 'utf8');
  assert.match(vzor, /\n\s+port:\s*3001\b/);
  await writeFile(path.join(data, 'nastaveni.yaml'), vzor.replace(/(\n\s+port:\s*)3001\b/, (_, prefix) => prefix + brana));
  const env = path.join(data, '.env');
  await writeFile(env, 'HUGO_DEMO=1\nHUGO_LOCAL_ONLY=1\n');
  const proces = spawn(process.execPath, ['--import', 'tsx', 'src/server/produkce.ts'], {
    cwd: slozka, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...Object.fromEntries(Object.entries(process.env).filter(([k]) =>
        /^(path|home|userprofile|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|tz|ci|localappdata|appdata)$/i.test(k))),
      HUGO_API_PORT: String(api), HUGO_DATA_DIR: data, HUGO_ENV_FILE: env, ...navic,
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
  t.after(ukoncit);
  for (let i = 0; i < 300; i++) {
    if (proces.exitCode !== null || log.includes('HUGO Centrum běží na')) break;
    await cekat(100);
  }
  if (proces.exitCode !== null) { await konec; zavreno = true; }
  return { api: 'http://' + host + ':' + api, brana: 'http://' + host + ':' + brana, ukoncit, log: () => log, kod: proces.exitCode };
}

test('spuštění Centra bez síťových integrací, přihlášení, vypnuté ukázky, zámek a ukončení', { timeout: 65_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  assert.match(server.log(), /jen na tomto počítači/);
  let cookie;
  const volat = (cesta, telo) => fetch(server.api + cesta, {
    method: telo ? 'POST' : 'GET', signal: AbortSignal.timeout(10_000),
    headers: { ...(cookie && { cookie }), ...(telo && { 'Content-Type': 'application/json' }) },
    body: telo ? JSON.stringify(telo) : undefined,
  });
  for (const cesta of ['/', '/navstevy', '/rodice', '/mobile-v2/web/']) {
    const stranka = await volat(cesta);
    assert.equal(stranka.status, 200);
    assert.match(stranka.headers.get('content-security-policy'), /frame-ancestors 'none'/);
    const html = await stranka.text();
    const skript = html.match(/<script [^>]*src="([^"]+)"/)?.[1];
    assert.ok(skript, 'Chybí sestavený vstup rozhraní');
    assert.equal((await volat(skript)).status, 200);
  }
  assert.equal((await volat('/.env')).status, 404);
  assert.equal((await volat('/api/stav')).status, 401);
  assert.equal((await fetch(server.brana + '/api/rodic/ja')).status, 404);
  const heslo = 'Ukazkove-heslo-99';
  const uzivatel = await volat('/api/ucet/prvni-spravce', { jmeno: 'Test Centra', osobni_cislo: 'ukazka', heslo, heslo2: heslo });
  assert.equal(uzivatel.status, 200);
  assert.match(uzivatel.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/);
  cookie = uzivatel.headers.get('set-cookie').split(';')[0];
  const stav = await volat('/api/stav');
  assert.equal(stav.status, 200);
  assert.equal(stav.headers.get('cache-control'), 'no-store');
  const { nastaveni, zarizeni } = await stav.json();
  assert.equal(zarizeni.length, 0);
  for (const cesta of ['/api/iris/seed', '/api/uceni/demo']) assert.equal((await volat(cesta, {})).status, 403);
  const oddeleni = nastaveni.oddeleni[0];
  const navsteva = await volat('/api/navstevy', { jmeno: 'Zkouška', vek: '6', vysetreni: 'odber', oddeleni });
  assert.equal(navsteva.status, 200);
  const pozvanka = await volat('/api/navstevy/' + (await navsteva.json()).id + '/rodic', {});
  assert.equal(pozvanka.status, 503);
  assert.match((await pozvanka.json()).chyba, /správce/);
  const ucet = await volat('/api/domov/ucty', { jmeno: 'Rodič', dite: 'Zkouška', oddeleni });
  assert.equal(ucet.status, 200);
  assert.equal((await volat('/api/domov/ucty/' + (await ucet.json()).id + '/aktivace', {})).status, 503);
  assert.equal((await volat('/api/ucet/zamknout', {})).status, 200);
  assert.equal((await volat('/api/domov/ucty')).status, 423);
  assert.equal((await volat('/api/navstevy')).status, 423);
  await server.ukoncit();
  assert.doesNotMatch(server.log(), /Zkouška|Ukazkove-heslo|hugo_relace/);
});

test('neúplné nastavení tunelu odmítne bez vypsání klíče', { timeout: 45_000 }, async (t) => {
  const server = await spustit(t, { RELAY_TOKEN: 'Skryta-zkusebni-hodnota' });
  assert.equal(server.kod, 1);
  assert.match(server.log(), /RODIC_URL/);
  assert.doesNotMatch(server.log(), /Skryta-zkusebni-hodnota/);
});
