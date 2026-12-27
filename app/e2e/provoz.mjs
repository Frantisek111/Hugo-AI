/**
 * Ověření sestaveného Centra. Spusťte po npm run build pomocí node --test e2e/provoz.mjs.
 * Izolovaná složka, dva náhodné porty na zpětné smyčce, žádné skutečné klíče, jména ani síťové služby.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { spustit } from './spustit-centrum.mjs';

test('spuštění Centra bez síťových integrací, přihlášení, vypnuté ukázky, zámek a ukončení', { timeout: 65_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  assert.match(server.log(), /jen na tomto počítači/);
  let cookie;
  const volat = (cesta, telo, metoda, hlavicky) => fetch(server.api + cesta, {
    method: metoda ?? (telo ? 'POST' : 'GET'), signal: AbortSignal.timeout(10_000),
    headers: { ...(cookie && { cookie }), ...(telo && { 'Content-Type': 'application/json' }), ...hlavicky },
    body: telo ? JSON.stringify(telo) : undefined,
  });
  const zivyStav = async () => {
    const odpoved = await volat('/api/udalosti');
    assert.equal(odpoved.status, 200);
    const cteni = odpoved.body.getReader();
    const dekoder = new TextDecoder();
    let data = '';
    try {
      while (!data.includes('\n\n')) {
        const { done, value } = await cteni.read();
        assert.ok(!done, 'Chybí úvodní stav v živém spojení');
        data += dekoder.decode(value, { stream: true });
      }
      const [udalost, radek] = data.split('\n');
      assert.equal(udalost, 'event: snapshot');
      assert.ok(radek.startsWith('data: '));
      return JSON.parse(radek.slice(6));
    } finally { await cteni.cancel(); }
  };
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
  assert.equal((await volat('/api/ukazka/rodic')).status, 404);
  const stav = await volat('/api/stav');
  assert.equal(stav.status, 200);
  assert.equal(stav.headers.get('cache-control'), 'no-store');
  const { nastaveni, zarizeni, revize_nastaveni } = await stav.json();
  assert.equal(zarizeni.length, 0);
  assert.deepEqual(Object.keys(revize_nastaveni).sort(), Object.keys(nastaveni).sort());
  for (const revize of Object.values(revize_nastaveni)) assert.match(revize, /^[a-f0-9]{64}$/);
  assert.deepEqual((await zivyStav()).revize_nastaveni, revize_nastaveni);
  const ulozit = (zmena, revize) => volat('/api/nastaveni', zmena, 'PUT', {
    'X-Hugo-Nastaveni': JSON.stringify(Object.fromEntries(Object.keys(zmena).map((k) => [k, revize[k]]))),
  });
  const konflikt = { chyba: 'Nastavení se mezitím změnilo. Zkontrolujte aktuální hodnoty.' };
  const bezRevize = await volat('/api/nastaveni', { oddeleni: nastaveni.oddeleni }, 'PUT');
  assert.equal(bezRevize.status, 409);
  assert.deepEqual(await bezRevize.json(), konflikt);
  for (const cesta of ['/api/iris/seed', '/api/uceni/demo']) assert.equal((await volat(cesta, {})).status, 403);
  const oddeleni = nastaveni.oddeleni[0];
  const navsteva = await volat('/api/navstevy', { jmeno: 'Zkouška', vek: '6', vysetreni: 'odber', oddeleni });
  assert.equal(navsteva.status, 200);
  const id = (await navsteva.json()).id;
  const pozvanka = await volat('/api/navstevy/' + id + '/rodic', {});
  assert.equal(pozvanka.status, 503);
  assert.match((await pozvanka.json()).chyba, /správce/);
  const odebrat = () => ulozit({ oddeleni: nastaveni.oddeleni.slice(1) }, revize_nastaveni);
  const cekajici = await odebrat();
  assert.equal(cekajici.status, 409);
  assert.match((await cekajici.json()).chyba, /návštěvy/);
  assert.equal((await volat('/api/navstevy/' + id + '/uzavrit', {})).status, 200);
  assert.equal((await odebrat()).status, 200);
  const stare = await ulozit({ oddeleni: nastaveni.oddeleni }, revize_nastaveni);
  assert.equal(stare.status, 409);
  assert.deepEqual(await stare.json(), konflikt);
  const upozorneni = { ...nastaveni.upozorneni, zvuk: !nastaveni.upozorneni.zvuk };
  const jine = await ulozit({ upozorneni }, revize_nastaveni);
  assert.equal(jine.status, 200);
  assert.deepEqual(await jine.json(), { ...nastaveni, oddeleni: nastaveni.oddeleni.slice(1), upozorneni });
  const nove = await zivyStav();
  assert.notEqual(nove.revize_nastaveni.oddeleni, revize_nastaveni.oddeleni);
  assert.notEqual(nove.revize_nastaveni.upozorneni, revize_nastaveni.upozorneni);
  const vratit = await ulozit({ oddeleni: nastaveni.oddeleni, upozorneni: nastaveni.upozorneni }, nove.revize_nastaveni);
  assert.equal(vratit.status, 200);
  assert.deepEqual(await vratit.json(), nastaveni);
  const ucet = await volat('/api/domov/ucty', { jmeno: 'Rodič', dite: 'Zkouška', oddeleni });
  assert.equal(ucet.status, 503);
  const domov = await (await volat('/api/domov')).json();
  assert.equal(domov.pristup, 'vypnuto');
  assert.deepEqual(domov.ucty, []);
  assert.equal((await volat('/api/ucet/zamknout', {})).status, 200);
  assert.equal(Object.hasOwn(await zivyStav(), 'revize_nastaveni'), false);
  assert.equal((await volat('/api/domov/ucty')).status, 423);
  assert.equal((await volat('/api/domov')).status, 423);
  assert.equal((await volat('/api/navstevy')).status, 423);
  await server.ukoncit();
  assert.doesNotMatch(server.log(), /Zkouška|Ukazkove-heslo|hugo_relace/);
  assert.ok(!server.log().includes(revize_nastaveni.oddeleni));
  const znovu = await spustit(t, {}, { restart: server });
  assert.equal(znovu.kod, null, znovu.log());
  const stavUctu = await fetch(znovu.api + '/api/ucet/stav');
  assert.equal((await stavUctu.json()).prvniSpusteni, false);
  await znovu.ukoncit();
});

test('běžící Centrum odmítne další spuštění i zálohu stejných dat, po vypnutí lze účet obnovit', { timeout: 100_000 }, async (t) => {
  const server = await spustit(t);
  assert.equal(server.kod, null, server.log());
  const prihlaseni = { osobni_cislo: 'obnova', heslo: 'Zkouska-obnovy-42' };
  const ucet = async (centrum, cesta, telo) => {
    const odpoved = await fetch(centrum.api + '/api/ucet/' + cesta, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(telo), signal: AbortSignal.timeout(10_000),
    });
    assert.equal(odpoved.status, 200);
    assert.ok(odpoved.headers.has('set-cookie'));
    await odpoved.body?.cancel();
  };
  await ucet(server, 'prvni-spravce', { ...prihlaseni, heslo2: prihlaseni.heslo, jmeno: 'Test obnovy' });

  const data = await realpath(server.data);
  const dalsi = await spustit(t, {}, { restart: server });
  assert.notEqual(dalsi.api, server.api);
  assert.equal(dalsi.kod, 1);
  const overOdmitnuti = (zprava) => {
    assert.match(zprava, /Složku dat se nepodařilo rezervovat/);
    assert.doesNotMatch(zprava, /Zkouska-obnovy|Test obnovy|hugo_relace|hugo-provoz-/);
  };
  overOdmitnuti(dalsi.log());

  const zaklad = await realpath(await mkdtemp(path.join(tmpdir(), 'hugo-obnova-')));
  t.after(() => rm(zaklad, { recursive: true, force: true }));
  const zaloha = path.join(zaklad, 'zaloha');
  const novaData = path.join(zaklad, 'obnoveno');
  const skript = fileURLToPath(new URL('../scripts/zaloha.mjs', import.meta.url));
  const prikaz = (...args) => spawnSync(process.execPath, [skript, ...args], {
    timeout: 10_000, encoding: 'utf8',
    env: Object.fromEntries(Object.entries(process.env).filter(([k]) =>
      /^(path|home|userprofile|systemroot|windir|temp|tmp|tmpdir|lang|tz)$/i.test(k))),
  });
  const vytvor = () => prikaz('vytvor', '--offline', data, zaloha);
  const predcasna = vytvor();
  assert.equal(predcasna.status, 1);
  overOdmitnuti(predcasna.stderr);
  assert.equal(predcasna.stdout, '');
  assert.deepEqual(await readdir(zaklad), []);
  const stav = await fetch(server.api + '/api/ucet/stav', { signal: AbortSignal.timeout(10_000) });
  assert.equal(stav.status, 200);
  assert.equal((await stav.json()).prvniSpusteni, false);
  await server.ukoncit();

  const kopie = vytvor();
  assert.equal(kopie.status, 0, kopie.stderr);
  const otisk = kopie.stdout.trim().split('\n').at(-1);
  assert.match(otisk, /^[a-f0-9]{64}$/);
  const obnova = prikaz('obnov', '--offline', zaloha, novaData, otisk);
  assert.equal(obnova.status, 0, obnova.stderr);
  // Soubor s nastavením služby se do zálohy nekopíruje. Připravíme ho zvlášť.
  await writeFile(path.join(novaData, '.env'), 'HUGO_LOCAL_ONLY=1\n', { flag: 'wx' });
  const obnovene = await spustit(t, {}, { restart: { ...server, data: novaData } });
  assert.equal(obnovene.kod, null, obnovene.log());
  await ucet(obnovene, 'prihlasit', prihlaseni);
  await obnovene.ukoncit();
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
