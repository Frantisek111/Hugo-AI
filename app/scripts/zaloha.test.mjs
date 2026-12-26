import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { proved } from './zaloha.mjs';

const program = fileURLToPath(new URL('./zaloha.mjs', import.meta.url));
const soukrome = 'Pouze-smyšlený-údaj';
const soubory = {
  'uzivatele.json': JSON.stringify([{ id: 'zkouska', jmeno: soukrome }]),
  'zarizeni.yaml': 'zarizeni: []\n',
  'nastaveni.yaml': 'oddeleni: []\n',
  'domov.json': '{"zapujcky":[]}',
  'navstevy.jsonl': '{"id":"zkouska"}\n',
  'audit.jsonl': '{"akce":"zkouska"}\n',
  'parovani.json': '{"medvidek":"zkouska"}',
  'udalosti/2026-01-02/hugo-01.jsonl': '{"typ":"zkouska"}\n',
  'firmware/zkouska.bin': Buffer.alloc(140_000, 42),
  'prazdny.log': '',
};

function priprav(t) {
  const zaklad = fs.mkdtempSync(path.join(fs.realpathSync(tmpdir()), 'hugo-zkouska-'));
  t.after(() => fs.rmSync(zaklad, { recursive: true, force: true }));
  const zdroj = path.join(zaklad, 'Smyšlený zdroj');
  const zaloha = path.join(zaklad, 'zaloha');
  const cil = path.join(zaklad, 'obnova');
  fs.mkdirSync(zdroj);
  for (const [jmeno, obsah] of Object.entries(soubory)) {
    const soubor = path.join(zdroj, jmeno);
    fs.mkdirSync(path.dirname(soubor), { recursive: true });
    fs.writeFileSync(soubor, obsah);
  }
  fs.mkdirSync(path.join(zdroj, 'prazdna'));
  const vytvor = ['vytvor', '--offline', zdroj, zaloha];
  const spust = (args, stav = 0) => {
    const r = spawnSync(process.execPath, [program, ...args], { cwd: zaklad, encoding: 'utf8' });
    assert.equal(r.status, stav, r.stderr);
    assert.match(r.stderr, /šifrované.*ACL/);
    for (const slovo of [soukrome, 'Smyšlený zdroj', zaklad, 'Error:']) {
      assert.ok(!(r.stdout + r.stderr).includes(slovo));
    }
    return r;
  };
  return { zaklad, zdroj, zaloha, cil, vytvor, spust };
}

test('samostatné příkazy zkopírují, ověří a obnoví zkušební data včetně prázdných složek', (t) => {
  const { zdroj, zaloha, cil, vytvor, spust } = priprav(t);
  const mimo = ['.env', '.env.local', '.sim-tokeny.json', 'audit.jsonl.123.tmp', 'udalosti/.env', 'test.swp', 'test.pem', 'proxy.key', 'x.pfx'];
  for (const jmeno of mimo) fs.writeFileSync(path.join(zdroj, jmeno), soukrome);
  assert.match(spust(['--help']).stdout, /--offline/);
  const otisk = spust(vytvor).stdout.trim().split('\n').at(-1);
  assert.match(otisk, /^[a-f0-9]{64}$/);
  assert.match(spust(['over', zaloha, otisk]).stdout, /odpovídá/);
  assert.match(spust(['obnov', '--offline', zaloha, cil, otisk]).stdout, /Obnova ověřena/);
  for (const slozka of [path.join(zaloha, 'data'), cil]) {
    assert.ok(fs.statSync(path.join(slozka, 'prazdna')).isDirectory());
    for (const jmeno of Object.keys(soubory)) {
      const soubor = path.join(slozka, jmeno);
      assert.deepEqual(fs.readFileSync(soubor), fs.readFileSync(path.join(zdroj, jmeno)));
      if (process.platform !== 'win32') assert.equal(fs.statSync(soubor).mode & 0o077, 0);
    }
    for (const jmeno of mimo) assert.ok(!fs.existsSync(path.join(slozka, jmeno)));
  }
  assert.ok(!fs.existsSync(path.join(cil, 'manifest.json')));
  const manifest = path.join(zaloha, 'manifest.json');
  assert.ok(!fs.readFileSync(manifest, 'utf8').includes(soukrome));
  if (process.platform !== 'win32') {
    for (const cesta of [manifest, zaloha, cil]) assert.equal(fs.statSync(cesta).mode & 0o077, 0);
  }
});

test('vyžaduje zastavení, úplné cesty a samostatný nový cíl, nic nepřepíše', (t) => {
  const { zaklad, zdroj, zaloha, cil, vytvor, spust } = priprav(t);
  assert.match(spust(['vytvor', zdroj, zaloha], 1).stderr, /--offline/);
  spust(['vytvor', '--offline', path.join(zaklad, soukrome), zaloha], 1);
  for (const adresa of [zdroj, zaklad, path.join(zdroj, 'vnorena'), '.', 'zaloha', path.parse(zdroj).root]) {
    assert.throws(() => proved(['vytvor', '--offline', zdroj, adresa]), /cesty/);
  }
  assert.ok(!fs.existsSync(zaloha));
  const otisk = proved(vytvor).split('\n').at(-1);
  assert.throws(() => proved(vytvor), /existuje/);
  const obnov = ['obnov', '--offline', zaloha, cil, otisk];
  fs.mkdirSync(cil);
  assert.throws(() => proved(obnov), /existuje/);
  fs.writeFileSync(path.join(cil, 'audit.jsonl'), soukrome);
  assert.throws(() => proved(obnov), /existuje/);
  assert.equal(fs.readFileSync(path.join(cil, 'audit.jsonl'), 'utf8'), soukrome);
  assert.throws(() => proved(['obnov', '--offline', zaloha, path.join(zaloha, 'jine'), otisk]), /cesty/);
});

test('odhalí chybějící, přidané nebo změněné soubory i změnu samotného manifestu před obnovou', (t) => {
  const { zaloha, cil, vytvor } = priprav(t);
  const otisk = proved(vytvor).split('\n').at(-1);
  function odmitne(hodnota = otisk) {
    assert.throws(() => proved(['over', zaloha, hodnota]), /nesouhlasí/);
    assert.throws(() => proved(['obnov', '--offline', zaloha, cil, hodnota]), /nesouhlasí/);
    assert.ok(!fs.existsSync(cil));
  }
  odmitne('0'.repeat(64));
  const audit = path.join(zaloha, 'data/audit.jsonl');
  fs.writeFileSync(audit, 'změna');
  odmitne();
  fs.unlinkSync(audit);
  odmitne();
  fs.writeFileSync(audit, soubory['audit.jsonl']);
  const pridany = path.join(zaloha, 'data/.env');
  fs.writeFileSync(pridany, soukrome);
  odmitne();
  fs.unlinkSync(pridany);
  fs.writeFileSync(path.join(zaloha, 'manifest.json'), '{"obsah":[{"soubor":"../../mimo"}]}');
  odmitne();
});

test('odmítne odkazy ve zdroji, v cílové cestě i v ověřované záloze', (t) => {
  const { zaklad, zdroj, zaloha, vytvor, cil } = priprav(t);
  const odkaz = path.join(zaklad, 'odkaz');
  fs.symlinkSync(zdroj, odkaz, 'junction');
  assert.throws(() => proved(['vytvor', '--offline', odkaz, zaloha]), /Odkazy/);
  assert.throws(() => proved(['vytvor', '--offline', zdroj, path.join(odkaz, 'cil')]), /Odkazy/);
  const uvnitr = path.join(zdroj, 'vedle');
  fs.symlinkSync(zaklad, uvnitr, 'junction');
  assert.throws(() => proved(vytvor), /Odkazy/);
  fs.unlinkSync(uvnitr);
  fs.linkSync(path.join(zdroj, 'uzivatele.json'), uvnitr);
  assert.throws(() => proved(vytvor), /Odkazy/);
  fs.unlinkSync(uvnitr);
  const otisk = proved(vytvor).split('\n').at(-1);
  fs.symlinkSync(zdroj, path.join(zaloha, 'data/vedle'), 'junction');
  assert.throws(() => proved(['obnov', '--offline', zaloha, cil, otisk]), /Odkazy/);
  assert.ok(!fs.existsSync(cil));
});

test('změna již zkopírovaného souboru zneplatní výsledek, neúplná kopie nemá manifest', (t) => {
  const { zdroj, zaloha, vytvor } = priprav(t);
  const puvodni = fs.writeFileSync;
  let zapisy = 0;
  t.mock.method(fs, 'writeFileSync', (fd, ...args) => {
    if (typeof fd === 'number' && ++zapisy === 2) puvodni(path.join(zdroj, 'audit.jsonl'), 'změna');
    return puvodni(fd, ...args);
  });
  assert.throws(() => proved(vytvor), /změnil/);
  assert.ok(!fs.existsSync(path.join(zaloha, 'manifest.json')));
});

test('změna zálohy mezi ověřením a zápisem nedokončí obnovu', (t) => {
  const { zaloha, cil, vytvor } = priprav(t);
  const otisk = proved(vytvor).split('\n').at(-1);
  const vytvorit = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (jmeno, ...args) => {
    if (jmeno === cil) fs.appendFileSync(path.join(zaloha, 'data/audit.jsonl'), soukrome);
    return vytvorit(jmeno, ...args);
  });
  assert.throws(() => proved(['obnov', '--offline', zaloha, cil, otisk]), /změnil/);
  assert.ok(!fs.existsSync(path.join(cil, 'audit.jsonl')));
});

test('předčasný konec čtení nevytvoří platnou zálohu', (t) => {
  const { zaloha, vytvor } = priprav(t);
  t.mock.method(fs, 'readSync', () => 0, { times: 1 });
  assert.throws(() => proved(vytvor), /změnil/);
  assert.ok(!fs.existsSync(path.join(zaloha, 'manifest.json')));
});
