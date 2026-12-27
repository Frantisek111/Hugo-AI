/** Jen dočasná instalace bez služeb nemocnice. Spuštění z app pomocí node --test e2e/ukazka.mjs. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readdir, writeFile } from 'node:fs/promises';
import test from 'node:test';
import { setTimeout as cekat } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { rezervovatData } from '../src/server/provoz/rezervaceDat.mjs';
import { spustit } from './spustit-centrum.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const prostredi = Object.fromEntries(Object.entries(process.env).filter(([k]) =>
  /^(path|home|userprofile|systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|tz|ci|localappdata|appdata)$/i.test(k)));
const tajne = 'jen-pro-mistni-zkousku';

function ukazka(t, env) {
  const proces = spawn(process.execPath, ['--import', 'tsx', 'scripts/demo-rodic.ts', '--rychle'], {
    cwd, stdio: ['ignore', 'pipe', 'pipe'], env: { ...prostredi, ...env },
  });
  const hotovo = once(proces, 'close');
  let zpravy = '';
  for (const proud of [proces.stdout, proces.stderr]) proud.on('data', (b) => { zpravy += b; });
  const pojistka = setTimeout(() => proces.kill('SIGKILL'), 50_000);
  hotovo.then(() => clearTimeout(pojistka), () => clearTimeout(pojistka));
  t.after(() => { if (proces.exitCode === null && proces.signalCode === null) proces.kill('SIGKILL'); });
  const vystup = () => zpravy.replace(/[A-Z2-9]{3}-[A-Z2-9]{3}/g, '…');
  const kod = async () => {
    for (let i = 0; i < 250 && proces.exitCode === null; i++) {
      const nalez = zpravy.match(/Kód pro místní ukázku ([A-Z2-9]{3}-[A-Z2-9]{3})/);
      if (nalez) return nalez[1];
      await cekat(100);
    }
    assert.fail('Ukázka nepředala kód. ' + vystup());
  };
  return { proces, hotovo, vystup, kod };
}

test('spuštění ukázky odmítne produkci, chybějící souhlas a jiné adresy ještě před přihlášením', async (t) => {
  for (const env of [
    { HUGO_DEMO: '0' }, { NODE_ENV: 'production' }, { HUGO_API_URL: 'https://nemocnice.invalid/' },
    { HUGO_BRANA_URL: 'ws://127.0.0.1:8080/zaznam' }, { HUGO_API_URL: 'http://uzivatel:' + tajne + '@127.0.0.1:3001' },
  ]) {
    const skript = ukazka(t, { HUGO_DEMO: '1', HUGO_DEMO_COOKIE: tajne, ...env });
    assert.equal((await skript.hotovo)[0], 1);
    assert.match(skript.vystup(), /Místní ukázka vyžaduje|Pro ukázku použijte/);
    assert.ok(!skript.vystup().includes(tajne));
  }
});

for (const [zdroj, volby, rezim] of [
  ['z prostředí', { NODE_ENV: 'production', DOTENV_CONFIG_OVERRIDE: 'true' }, 'development'],
  ['ze souboru .env', {}, 'production'],
]) {
  test('vývojové API odmítne provozní režim ' + zdroj + ' před otevřením úložiště', { timeout: 45_000 }, async (t) => {
    const server = await spustit(t, volby, {
      ukazka: true,
      priprav: (_data, soubor) => writeFile(soubor, 'NODE_ENV=' + rezim + '\nHUGO_LOCAL_ONLY=1\nTEST=' + tajne + '\n'),
    });
    assert.equal(server.kod, 1);
    assert.match(server.log(), /Pro provoz Centra použijte npm start\./);
    assert.ok(!server.log().includes(tajne));
    assert.doesNotMatch(server.log(), /hugo-provoz-|Centrum běží/);
    assert.deepEqual((await readdir(server.data)).sort(), ['.env', 'nastaveni.yaml']);
  });
}

test('vývojové API sdílí rezervaci dat s provozním spouštěčem a zálohou', { timeout: 100_000 }, async (t) => {
  const ukazkove = await spustit(t, {}, { ukazka: true });
  assert.equal(ukazkove.kod, null, ukazkove.log());
  const provozni = await spustit(t, {}, { restart: ukazkove });
  assert.notEqual(provozni.api, ukazkove.api);
  assert.equal(provozni.kod, 1);
  assert.match(provozni.log(), /Složku dat se nepodařilo rezervovat/);
  const stav = await fetch(ukazkove.api + '/api/ucet/stav', { signal: AbortSignal.timeout(10_000) });
  assert.equal(stav.status, 200);
  assert.equal((await stav.json()).prvniSpusteni, true);
  await ukazkove.ukoncit();

  // Stejnou rezervaci drží i nástroj po celou dobu vytváření zálohy.
  const uvolnit = await rezervovatData(ukazkove.data);
  try {
    const dalsi = await spustit(t, {}, { ukazka: true, restart: ukazkove });
    assert.equal(dalsi.kod, 1);
    assert.match(dalsi.log(), /Složku dat se nepodařilo rezervovat/);
    assert.doesNotMatch(dalsi.log(), /hugo-provoz-|Centrum běží/);
  } finally {
    await uvolnit();
  }
});

test('rodič uvidí jen svoji ukázku, vrácení i přerušení uvolní téhož medvídka a ukončí přístup', { timeout: 150_000 }, async (t) => {
  const s = await spustit(t, {}, { ukazka: true });
  assert.equal(s.kod, null, s.log());
  const heslo = 'Ukazkove-heslo-99';
  const uzivatel = await fetch(s.api + '/api/ucet/prvni-spravce', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jmeno: 'Test Centra', osobni_cislo: 'ukazka', heslo, heslo2: heslo }),
  });
  assert.equal(uzivatel.status, 200);
  const cookie = uzivatel.headers.get('set-cookie').split(';')[0];
  const stav = () => fetch(s.api + '/api/stav', { headers: { cookie } }).then((r) => r.json());
  const env = { HUGO_DEMO: '1', HUGO_DEMO_COOKIE: cookie, HUGO_API_URL: s.api, HUGO_BRANA_URL: s.brana };
  const jinyPort = ukazka(t, { ...env, HUGO_BRANA_URL: s.api });
  assert.equal((await jinyPort.hotovo)[0], 1);
  assert.match(jinyPort.vystup(), /brána nepatří tomuto Centru/);
  assert.equal((await stav()).zarizeni.length, 0);

  const prihlasit = (kod) => fetch(s.brana + '/api/rodic/pripojit', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kod }),
  });
  let medvidek;
  const navstevy = new Set();
  for (const prerusit of process.platform === 'win32' ? [false, false] : [false, true, false]) {
    // První běh použije vlastní přihlášení a odhlášení. Další zachovají předanou relaci.
    const skript = ukazka(t, navstevy.size ? env : {
      HUGO_DEMO: '1', HUGO_API_URL: s.api, HUGO_DEMO_OSOBNI_CISLO: 'ukazka', HUGO_DEMO_HESLO: heslo,
    });
    const kod = await skript.kod();
    const spojeni = await prihlasit(kod);
    assert.equal(spojeni.status, 200);
    const { token, navsteva } = await spojeni.json();
    assert.equal(navsteva.jmeno, 'Ema');
    const pohled = () => fetch(s.brana + '/api/rodic/navsteva', { headers: { authorization: 'Bearer ' + token } });
    assert.equal((await pohled()).status, 200);
    const behem = await stav();
    assert.equal(behem.zarizeni.length, 1);
    medvidek ??= behem.zarizeni[0].id;
    const nav = behem.navstevy[medvidek];
    assert.equal(nav.dite_jmeno, 'Ema');
    assert.equal(navstevy.has(nav.id), false);
    navstevy.add(nav.id);
    if (prerusit) skript.proces.kill('SIGINT');
    assert.equal((await skript.hotovo)[0], 0, skript.vystup());
    assert.match(skript.vystup(), /Přístup rodiče je zrušený/);
    if (!prerusit) assert.match(skript.vystup(), /Prosba je vyřízená/);
    assert.ok(!skript.vystup().includes(cookie));
    assert.ok(!skript.vystup().includes(heslo));
    assert.equal((await pohled()).status, 401);
    // Pět pokusů za minutu pro tutéž adresu. Ověřujeme skutečné odvolání, ne chybu vyčerpaného limitu.
    if (navstevy.size <= 2) assert.equal((await prihlasit(kod)).status, 404);
    const po = await stav();
    assert.equal(po.navstevy[medvidek], undefined);
    assert.equal(po.spojeni[medvidek].nepotvrzeno, undefined);
    assert.equal(po.zarizeni[0].CHILD_NAME, '');
    assert.equal(po.zarizeni[0].CHILD_AGE, '');
    assert.deepEqual(po.zarizeni[0].pamet, []);
  }
  await s.ukoncit();
  assert.doesNotMatch(s.log(), /Ukazkove-heslo|hugo_relace|Prosí o deku/);
});
