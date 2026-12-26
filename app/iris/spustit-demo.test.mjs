import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { spustitDemo } from './spustit-demo.mjs';

const host = 'unix:///var/run/docker.sock';
const tajne = 'NEVYPISOVAT_TEST';
const povoleno = { HUGO_DEMO: '1' };
const uspech = { status: 0, stdout: tajne, stderr: tajne, signal: null };
const prikaz = (cil) => ['--host', cil, 'compose', '-f', 'iris/docker-compose.yml', 'up', '-d'];

function zkouska(env, cil = host, odpoved = uspech) {
  const zaznam = [];
  const vysledek = spustitDemo(env, (program, args, volby) => {
    zaznam.push({ program, args, volby });
    if (args[0] === 'context') return { status: 0, stdout: cil + '\n', stderr: '' };
    return odpoved;
  });
  assert.ok(!JSON.stringify(vysledek).includes(tajne));
  return { zaznam, vysledek };
}

test('spuštění vyžaduje přesný souhlas a neprodukční prostředí už před kontrolou Dockeru', () => {
  for (const env of [{}, { HUGO_DEMO: '0' }, { HUGO_DEMO: '1 ' }, { HUGO_DEMO: 'true' },
    { ...povoleno, NODE_ENV: 'production' }, { ...povoleno, NODE_ENV: ' Production ' }]) {
    const { zaznam, vysledek } = zkouska(env);
    assert.deepEqual(zaznam, []);
    assert.equal(vysledek.ok, false);
  }
});

test('místní ukázka má původní projekt, složku a soubor Compose bez dalších operací', () => {
  const { zaznam, vysledek } = zkouska(povoleno);
  assert.equal(vysledek.ok, true);
  assert.match(vysledek.zprava, /Přípravu FHIR spusťte samostatně/);
  assert.equal(zaznam.length, 2);
  assert.deepEqual(zaznam[0].args, ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
  assert.ok(zaznam[0].volby.timeout > 0 && zaznam[0].volby.timeout <= 10_000);
  const { program, args, volby } = zaznam[1];
  assert.equal(program, 'docker');
  assert.deepEqual(args, prikaz(host));
  assert.equal(volby.cwd, fileURLToPath(new URL('../', import.meta.url)));
  assert.equal(volby.shell, false);
  assert.equal(volby.killSignal, 'SIGKILL');
  assert.ok(volby.timeout > 0 && volby.timeout <= 300_000);
  assert.ok(volby.maxBuffer > 0 && volby.maxBuffer <= 256 * 1024);
  assert.deepEqual(volby.env, { HUGO_DEMO: '1', COMPOSE_PROJECT_NAME: 'iris', COMPOSE_DISABLE_ENV_FILE: '1' });
});

test('převezme původní projekt a obraz z terminálu a nepředá data nemocnice ani jiné volby Compose', () => {
  const obraz = 'demo.invalid/iris:ukazka';
  const cil = 'npipe:////./pipe/dockerDesktopLinuxEngine';
  const { zaznam, vysledek } = zkouska({
    ...povoleno, NODE_ENV: 'development', DOCKER_CONTEXT: 'desktop-linux',
    COMPOSE_PROJECT_NAME: 'moje-ukazka', IRIS_IMAGE: obraz, COMPOSE_FILE: tajne,
    COMPOSE_ENV_FILES: tajne, COMPOSE_REMOVE_ORPHANS: '1', COMPOSE_DISABLE_ENV_FILE: '0', IRIS_PASS: tajne,
  }, cil);
  assert.equal(vysledek.ok, true);
  assert.equal(zaznam.length, 2);
  assert.deepEqual(zaznam[0].volby.env, { DOCKER_CONTEXT: 'desktop-linux' });
  assert.deepEqual(zaznam[1].args, prikaz(cil));
  assert.deepEqual(zaznam[1].volby.env, {
    HUGO_DEMO: '1', COMPOSE_DISABLE_ENV_FILE: '1', COMPOSE_PROJECT_NAME: 'moje-ukazka', IRIS_IMAGE: obraz,
  });
  const primo = zkouska({ ...povoleno, DOCKER_HOST: host });
  assert.equal(primo.zaznam.length, 1);
  assert.deepEqual(primo.zaznam[0].args, prikaz(host));
});

test('odmítne vzdálený cíl a neplatné volby bez pokusu o spuštění', () => {
  for (const cil of ['ssh://test.invalid', 'tcp://127.0.0.1:2375', 'npipe:////server/pipe/docker', '']) {
    const { zaznam, vysledek } = zkouska(povoleno, cil);
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 1);
    assert.equal(zaznam[0].args[0], 'context');
  }
  for (const volby of [{ DOCKER_HOST: 'ssh://test.invalid' }, { DOCKER_HOST: host, DOCKER_CONTEXT: 'test' },
    { COMPOSE_PROJECT_NAME: '../cizi' }, { IRIS_IMAGE: 'test\njiny' }]) {
    const { zaznam, vysledek } = zkouska({ ...povoleno, ...volby });
    assert.equal(vysledek.ok, false);
    assert.ok(zaznam.every((p) => p.args[0] === 'context'));
  }
});

test('neopakovaný neúspěch, překročení limitu ani výjimka neprozradí výstup příkazu', () => {
  for (const chyba of [{ status: 1 }, { status: null }, { signal: 'SIGKILL' }, { error: new Error(tajne) },
    { error: Object.assign(new Error(tajne), { code: 'ETIMEDOUT' }) }]) {
    const { zaznam, vysledek } = zkouska(povoleno, host, { ...uspech, ...chyba });
    assert.equal(zaznam.length, 2);
    assert.equal(vysledek.ok, false);
    if (chyba.error?.code === 'ETIMEDOUT') assert.match(vysledek.zprava, /vypršel/);
  }
  const r = spustitDemo(povoleno, () => { throw new Error(tajne); });
  assert.equal(r.ok, false);
  assert.ok(!r.zprava.includes(tajne));
});

test('CLI nečte souhlas ze souboru a vrací neúspěch i při vypršení limitu', (t) => {
  const slozka = mkdtempSync(join(tmpdir(), 'hugo-iris-test-'));
  t.after(() => rmSync(slozka, { recursive: true, force: true }));
  const soubor = join(slozka, '.env');
  writeFileSync(soubor, 'HUGO_DEMO=1\nNODE_ENV=development\n');
  const skript = new URL('./spustit-demo.mjs', import.meta.url);
  // Nahrazení Dockeru před importem pokryje i kód, který vrací stav programu.
  const kod = [
    "import cp from 'node:child_process';",
    "import { syncBuiltinESMExports } from 'node:module';",
    'cp.spawnSync = () => ({ status: null, error: { code: "ETIMEDOUT" }, stderr: "' + tajne + '" });',
    'syncBuiltinESMExports();',
    'await import(' + JSON.stringify(skript.href) + ');',
  ].join('\n');
  for (const env of [{}, { HUGO_DEMO: '0' }, { ...povoleno, NODE_ENV: 'production' }, povoleno]) {
    const r = spawnSync(process.execPath, ['--input-type=module', '--eval', kod, fileURLToPath(skript)], {
      cwd: slozka, encoding: 'utf8', timeout: 5000,
      env: { PATH: '', SYSTEMROOT: process.env.SYSTEMROOT, HUGO_ENV_FILE: soubor, COMPOSE_ENV_FILES: soubor, ...env },
    });
    assert.equal(r.status, 1);
    assert.equal(r.stdout, '');
    assert.match(r.stderr, env === povoleno ? /vypršel/ : /mimo produkční režim/);
    assert.ok(!r.stderr.includes(tajne));
  }
});
