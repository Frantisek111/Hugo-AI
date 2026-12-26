/**
 * Ověření sestaveného Centra. Spusťte po npm run build pomocí node --test e2e/provoz.mjs.
 * Izolovaná složka, dva náhodné porty na zpětné smyčce, žádné skutečné klíče, jména ani síťové služby.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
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

async function spustit(t, navic = {}, { restart, priprav } = {}) {
  const data = restart?.data ?? await mkdtemp(path.join(tmpdir(), 'hugo-provoz-'));
  if (!restart) t.after(() => rm(data, { force: true, recursive: true }));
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
  return { data, portBrany: brana, api: 'http://' + host + ':' + api, brana: 'http://' + host + ':' + brana, ukoncit, log: () => log, kod: proces.exitCode };
}

test('spuštění Centra bez síťových integrací, přihlášení, vypnuté ukázky, zámek a ukončení', { timeout: 65_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  assert.match(server.log(), /jen na tomto počítači/);
  let cookie;
  const volat = (cesta, telo, metoda) => fetch(server.api + cesta, {
    method: metoda ?? (telo ? 'POST' : 'GET'), signal: AbortSignal.timeout(10_000),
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
  const id = (await navsteva.json()).id;
  const pozvanka = await volat('/api/navstevy/' + id + '/rodic', {});
  assert.equal(pozvanka.status, 503);
  assert.match((await pozvanka.json()).chyba, /správce/);
  const odebrat = () => volat('/api/nastaveni', { oddeleni: nastaveni.oddeleni.slice(1) }, 'PUT');
  const cekajici = await odebrat();
  assert.equal(cekajici.status, 409);
  assert.match((await cekajici.json()).chyba, /návštěvy/);
  assert.equal((await volat('/api/navstevy/' + id + '/uzavrit', {})).status, 200);
  assert.equal((await odebrat()).status, 200);
  assert.equal((await volat('/api/nastaveni', { oddeleni: nastaveni.oddeleni }, 'PUT')).status, 200);
  const ucet = await volat('/api/domov/ucty', { jmeno: 'Rodič', dite: 'Zkouška', oddeleni });
  assert.equal(ucet.status, 503);
  const domov = await (await volat('/api/domov')).json();
  assert.equal(domov.pristup, 'vypnuto');
  assert.deepEqual(domov.ucty, []);
  assert.equal((await volat('/api/ucet/zamknout', {})).status, 200);
  assert.equal((await volat('/api/domov/ucty')).status, 423);
  assert.equal((await volat('/api/domov')).status, 423);
  assert.equal((await volat('/api/navstevy')).status, 423);
  await server.ukoncit();
  assert.doesNotMatch(server.log(), /Zkouška|Ukazkove-heslo|hugo_relace/);
  const znovu = await spustit(t, {}, { restart: server });
  assert.equal(znovu.kod, null, znovu.log());
  const stavUctu = await fetch(znovu.api + '/api/ucet/stav');
  assert.equal((await stavUctu.json()).prvniSpusteni, false);
  await znovu.ukoncit();
});

test('neúplné nastavení tunelu odmítne bez vypsání klíče', { timeout: 45_000 }, async (t) => {
  const server = await spustit(t, { RELAY_TOKEN: 'Skryta-zkusebni-hodnota' });
  assert.equal(server.kod, 1);
  assert.match(server.log(), /RODIC_URL/);
  assert.doesNotMatch(server.log(), /Skryta-zkusebni-hodnota/);
});

test('prázdné složky a restart před založením správce nebrání první instalaci', { timeout: 65_000 }, async (t) => {
  const prvni = await spustit(t, {}, { priprav: (data) => mkdir(path.join(data, 'udalosti', '2026-01-02'), { recursive: true }) });
  assert.equal(prvni.kod, null, prvni.log());
  await prvni.ukoncit();
  const dalsi = await spustit(t, {}, { restart: prvni });
  assert.equal(dalsi.kod, null, dalsi.log());
  const stav = await fetch(dalsi.api + '/api/ucet/stav');
  assert.equal((await stav.json()).prvniSpusteni, true);
  await dalsi.ukoncit();
});

for (const [nazev, volby, priprav, zprava] of [
  ['změnu režimu přes dotenv', { DOTENV_CONFIG_OVERRIDE: 'true' },
    (_data, env) => writeFile(env, 'NODE_ENV=NeverejnaHodnota\nHUGO_LOCAL_ONLY=1\n'), /NODE_ENV/],
  ['vypnuté ověření certifikátu', {},
    (_data, env) => writeFile(env, 'NODE_TLS_REJECT_UNAUTHORIZED=0\n'), /NODE_TLS_REJECT_UNAUTHORIZED/],
  ['chybějící účty vedle návštěv', {},
    (data) => writeFile(path.join(data, 'navstevy.jsonl'), 'NeverejnaHodnota'), /chybí soubor účtů/],
  ['chybějící účty vedle rodinných údajů', {},
    (data) => writeFile(path.join(data, 'domov.json'), 'NeverejnaHodnota'), /chybí soubor účtů/],
  ['chybějící účty vedle přepisů', {}, async (data) => {
    const den = path.join(data, 'udalosti', '2026-01-02');
    await mkdir(den, { recursive: true });
    await writeFile(path.join(den, 'hugo-01.jsonl'), 'NeverejnaHodnota');
  }, /chybí soubor účtů/],
  ['chybějící nastavení vedle účtů', {}, async (data) => {
    await writeFile(path.join(data, 'uzivatele.json'), 'NeverejnaHodnota');
    await rm(path.join(data, 'nastaveni.yaml'));
  }, /nastaveni.yaml/],
  ['chybějící seznam medvídků vedle účtů', {},
    (data) => writeFile(path.join(data, 'uzivatele.json'), 'NeverejnaHodnota'), /zarizeni.yaml/],
  // Neplatný port navíc zabrání startu i při případné regresi kontroly cest.
  ['datovou složku ve webu', { HUGO_DATA_DIR: 'dist/NeverejnaHodnota', HUGO_API_PORT: '80' }, undefined, /HUGO_DATA_DIR/],
  ['soubor nastavení ve webu', { HUGO_ENV_FILE: 'dist/NeverejnaHodnota', HUGO_API_PORT: '80' }, undefined, /HUGO_ENV_FILE/],
]) {
  test('před zápisem odmítne ' + nazev, { timeout: 45_000 }, async (t) => {
    let pred;
    const server = await spustit(t, volby, { priprav: async (data, env) => {
      await priprav?.(data, env);
      pred = await readdir(data);
    } });
    assert.equal(server.kod, 1);
    assert.doesNotMatch(server.log(), /NeverejnaHodnota|Centrum běží|Brána pro medvídky běží/);
    assert.ok(!server.log().includes(server.data));
    assert.match(server.log(), zprava);
    assert.deepEqual(await readdir(server.data), pred);
  });
}
