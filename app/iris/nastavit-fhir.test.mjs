import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { nastavitFhir } from './nastavit-fhir.mjs';

const id = 'a7'.repeat(32);
const host = 'unix:///var/run/docker.sock';
const konec = 'HUGO-DEMO-FHIR-OK';
const tajne = 'SOUKROME_NEUKAZOVAT';
const env = { HUGO_DEMO: '1', IRIS_PASS: tajne, IRIS_FHIR_URL: tajne };
const porty = () => ({
  '1972/tcp': [{ HostIp: '127.0.0.1', HostPort: '1972' }],
  '52773/tcp': [{ HostIp: '127.0.0.1', HostPort: '52773' }],
});
const stav = () => [id, '/hugo-iris', 'running', '1', 'iris', 'no', porty()];
const odpoved = (stdout) => ({ status: 0, stdout: stdout + '\r\n', stderr: '', signal: null });

function zkouska({ prostredi = env, zmena = () => undefined, kontext = host } = {}) {
  const zaznam = [];
  const vysledek = nastavitFhir(prostredi, (program, args, volby) => {
    zaznam.push({ program, args, volby });
    const cislo = zaznam.length;
    return zmena(cislo, volby) ?? odpoved([kontext, id, JSON.stringify(stav()), tajne + '\n' + konec][cislo - 1]);
  });
  assert.doesNotMatch(JSON.stringify(vysledek), new RegExp(tajne));
  return { vysledek, zaznam };
}

test('místní ukázka má původní jména, soukromé porty, štítek a žádný automatický restart', () => {
  const soubor = (cesta) => readFileSync(new URL(cesta, import.meta.url), 'utf8');
  const compose = YAML.parse(soubor('./docker-compose.yml'));
  const { iris } = compose.services;
  assert.equal(iris.container_name, 'hugo-iris');
  assert.match(iris.labels['cz.hugo.iris-demo'], /^\$\{HUGO_DEMO:\?/);
  assert.equal(iris.restart, 'no');
  assert.deepEqual(iris.ports.sort(), ['127.0.0.1:1972:1972', '127.0.0.1:52773:52773']);
  assert.deepEqual(iris.volumes, ['./init:/hugo-init:ro', 'hugo-iris-data:/durable']);
  assert.deepEqual(iris.environment, ['ISC_DATA_DIRECTORY=/durable/iris']);
  assert.deepEqual(compose.volumes, { 'hugo-iris-data': null });
  const { scripts } = JSON.parse(soubor('../package.json'));
  assert.equal(scripts['iris:up'], 'docker compose -f iris/docker-compose.yml up -d');
  assert.equal(scripts['iris:fhir'], 'node iris/nastavit-fhir.mjs');
});

test('bez souhlasu nebo v produkci se ani nepokusí oslovit Docker', () => {
  for (const prostredi of [{}, { HUGO_DEMO: '0' }, { ...env, NODE_ENV: 'production' }, { ...env, NODE_ENV: ' Production ' }]) {
    const { vysledek, zaznam } = zkouska({ prostredi });
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 0);
  }
});

test('ověří štítek a provede příkaz pod stejným úplným ID přes připnutý místní socket', () => {
  for (const kontext of [host, 'npipe:////./pipe/dockerDesktopLinuxEngine']) {
    const { vysledek, zaznam } = zkouska({ kontext });
    assert.equal(vysledek.ok, true);
    assert.match(vysledek.zprava, /zaregistrována cesta \/fhir\/r4/);
    assert.equal(zaznam.length, 4);
    assert.deepEqual(zaznam[0].args, ['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']);
    const zaklad = ['--host', kontext, 'container', 'inspect', '--format'];
    assert.deepEqual(zaznam[1].args, [...zaklad, '{{.Id}}', 'hugo-iris']);
    assert.deepEqual(zaznam[2].args.slice(0, -2), zaklad);
    assert.match(zaznam[2].args.at(-2), /index \.Config\.Labels "cz\.hugo\.iris-demo"/);
    assert.equal(zaznam[2].args.at(-1), id);
    assert.deepEqual(zaznam[3].args, ['--host', kontext, 'exec', '-i', id, 'iris', 'session', 'IRIS', '-U', '%SYS']);
    for (const { program, args, volby } of zaznam) {
      assert.equal(program, 'docker');
      assert.equal(volby.shell, false);
      assert.equal(volby.killSignal, 'SIGKILL');
      assert.ok(volby.maxBuffer > 0 && volby.maxBuffer <= 256 * 1024);
      assert.ok(volby.timeout > 0 && volby.timeout <= (args.includes('exec') ? 300_000 : 10_000));
      assert.ok(!JSON.stringify(volby).includes(tajne));
    }
  }
});

test('v jednom příkazu ověří FHIR až po instalaci a nemění účty ani stávající prostor', () => {
  const { zaznam } = zkouska();
  const skript = zaznam[3].volby.input;
  assert.equal(skript.trim().split('\n').length, 1);
  assert.doesNotMatch(skript, /Security\.Users|[Pp]assword|UnExpire|\.Delete|\.Remove/);
  assert.match(skript, /if nova \{\s+do ##class\(HS\.FHIRServer\.Installer\)\.InstallNamespace/);
  assert.match(skript, /IsError\(stav\)/);
  assert.match(skript, /IsError\(vysledek\)/);
  assert.match(skript, /InstallInstance.*EndpointExists\("\/fhir\/r4"\) \{ halt \}.*write.*catch chyba \{\s+halt/);
  assert.ok(!skript.includes(konec), 'Pouhá ozvěna příkazu nesmí znamenat úspěch.');
  const { vysledek } = zkouska({ zmena: (i) => i === 4 ? odpoved(skript) : undefined });
  assert.equal(vysledek.ok, false);
});

test('nepřipojí se ke vzdálenému ani nejednoznačnému cíli', () => {
  for (const kontext of ['ssh://test.invalid', 'tcp://127.0.0.1:2375', 'npipe:////server/pipe/docker', '']) {
    const { vysledek, zaznam } = zkouska({ kontext });
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 1);
  }
  for (const vlastni of [{ DOCKER_HOST: 'ssh://test.invalid' }, { DOCKER_CONTEXT: 'test', DOCKER_HOST: host }]) {
    const { vysledek, zaznam } = zkouska({ prostredi: { ...env, ...vlastni } });
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 0);
  }
});

test('nepoužije krátké ID, přejmenovaný, zaměněný, zastavený ani neoznačený kontejner', () => {
  for (const hodnota of ['', 'hugo-iris', 'abcd', 'x'.repeat(64), id + '\n' + id]) {
    const { vysledek, zaznam } = zkouska({ zmena: (i) => i === 2 ? odpoved(hodnota) : undefined });
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 2);
  }
  for (const [index, hodnota] of [
    [0, 'c'.repeat(64)], [1, '/jiny'], [2, 'exited'], [3, null], [3, '0'], [3, '1\n'], [4, 'jina'], [5, 'always'],
    [6, {}], [6, { ...porty(), '1972/tcp': [{ HostIp: '0.0.0.0', HostPort: '1972' }] }],
    [6, { ...porty(), '9999/tcp': [{ HostIp: '::', HostPort: '9999' }] }],
  ]) {
    const chybnyStav = stav();
    chybnyStav[index] = hodnota;
    const { vysledek, zaznam } = zkouska({ zmena: (i) => i === 3 ? odpoved(JSON.stringify(chybnyStav)) : undefined });
    assert.equal(vysledek.ok, false);
    assert.equal(zaznam.length, 3);
  }
});

test('chyby, signál, překročení limitu ani text výjimky nezpůsobí úspěch či únik výstupu', () => {
  for (const faze of [1, 2, 3, 4]) {
    for (const chyba of [
      { status: 1 }, { signal: 'SIGKILL' }, { status: null }, { stderr: tajne },
      { error: Object.assign(new Error(tajne), { code: 'ENOBUFS' }) },
      { error: Object.assign(new Error(tajne), { code: 'ETIMEDOUT' }) },
    ]) {
      const { vysledek, zaznam } = zkouska({ zmena: (i) => i === faze ? { ...odpoved(tajne + '\n' + konec), ...chyba } : undefined });
      assert.equal(vysledek.ok, false);
      assert.equal(zaznam.length, faze);
      if (chyba.error?.code === 'ETIMEDOUT') assert.match(vysledek.zprava, /vypršel/);
    }
  }
  assert.equal(zkouska({ zmena: () => { throw new Error(tajne); } }).vysledek.ok, false);
  for (const text of ['', tajne, 'HUGO: FHIR endpoint', 'ozvěna ' + konec, konec + '\n' + tajne, konec + '\n' + konec]) {
    assert.equal(zkouska({ zmena: (i) => i === 4 ? odpoved(text) : undefined }).vysledek.ok, false);
  }
});

test('CLI v produkci skončí s chybou i se zapnutou ukázkou a nevypíše hodnoty prostředí', () => {
  const skript = fileURLToPath(new URL('./nastavit-fhir.mjs', import.meta.url));
  const vysledek = spawnSync(process.execPath, [skript], {
    env: { ...env, PATH: '', NODE_ENV: 'production', SYSTEMROOT: process.env.SYSTEMROOT },
    encoding: 'utf8', timeout: 5000,
  });
  assert.equal(vysledek.status, 1);
  assert.equal(vysledek.stdout, '');
  assert.match(vysledek.stderr, /mimo produkční režim/);
  assert.doesNotMatch(vysledek.stderr, new RegExp(tajne));
});

test('CLI předá stav procesu a nepřepíše výstup náhrady Dockeru ani při chybě', () => {
  const skript = new URL('./nastavit-fhir.mjs', import.meta.url);
  for (const kod of [0, 1]) {
    const odpovedi = [odpoved(host), odpoved(id), odpoved(JSON.stringify(stav())),
      { ...odpoved(tajne + '\n' + konec), status: kod }];
    // Nahrazení před importem pokryje i vstupní bod skriptu. PATH je pro jistotu prázdná.
    const nahrada = `
      import procesy from 'node:child_process';
      import { syncBuiltinESMExports } from 'node:module';
      const odpovedi = ${JSON.stringify(odpovedi)};
      procesy.spawnSync = () => odpovedi.shift();
      syncBuiltinESMExports();
      await import(${JSON.stringify(skript.href)});
      if (odpovedi.length) process.exitCode = 2;
    `;
    const r = spawnSync(process.execPath, ['--input-type=module', '--eval', nahrada, fileURLToPath(skript)], {
      env: { ...env, PATH: '', SYSTEMROOT: process.env.SYSTEMROOT }, encoding: 'utf8', timeout: 5000,
    });
    assert.equal(r.status, kod);
    assert.doesNotMatch(r.stdout + r.stderr, new RegExp(tajne + '|' + konec));
    if (kod) {
      assert.equal(r.stdout, '');
      assert.match(r.stderr, /nepodařilo ověřit/);
    } else {
      assert.equal(r.stderr, '');
      assert.match(r.stdout, /zaregistrována cesta/);
    }
  }
});
