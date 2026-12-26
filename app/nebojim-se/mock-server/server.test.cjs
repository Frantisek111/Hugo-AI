/** Jen syntetická data. Síťové testy používají výhradně náhodný port na 127.0.0.1. */
const assert = require('node:assert/strict');
const { Buffer } = require('node:buffer');
const { once } = require('node:events');
const http = require('node:http');
const { test } = require('node:test');
const { WebSocket } = require('ws');
const { toQR } = require('toqr');
require('../tests/nativni.ts');
const api = require('../src/net/api.ts');
const { precistSnimek } = require('../src/net/snapshot.ts');
const { textPlanu } = require('../src/content/procedures.ts');
const { adresaPro, spustit } = require('./server.js');
const vzor = require('./scenar.json');

const pripojit = '/api/rodic/pripojit';
const navsteva = '/api/rodic/navsteva';
const priprava = '/api/rodic/priprava';
const signal = () => AbortSignal.timeout(4000);

async function ukazka(t) {
  let dalsi;
  const server = await spustit({ port: 0, naplanovat(fn) { dalsi = fn; } });
  t.after(() => server.zavrit());
  const url = server.adresa;
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
  return { url, krok: () => dalsi() };
}

function dotaz(url, cesta, telo, hlavicky = {}) {
  const post = telo !== undefined;
  return new Promise((resolve, reject) => {
    const req = http.request(url + cesta, {
      method: post ? 'POST' : 'GET', signal: signal(),
      headers: { ...(post ? { 'content-type': 'application/json' } : {}), ...hlavicky },
    }, res => {
      let text = '';
      res.setEncoding('utf8');
      res.on('data', data => { text += data; });
      res.on('end', () => resolve({ kod: res.statusCode, hlavicky: res.headers, text }));
    });
    req.on('error', reject);
    if (post) req.write(typeof telo === 'string' || Buffer.isBuffer(telo) ? telo : JSON.stringify(telo));
    req.end();
  });
}

test('místní adresa je výchozí, LAN vyžaduje volbu a vlastní soukromou IPv4', async () => {
  assert.equal(adresaPro([]), '127.0.0.1');
  for (const address of ['10.0.1.2', '172.16.0.2', '172.31.0.5', '192.168.3.8']) {
    const rozhrani = () => ({ lan: [{ family: 'IPv4', internal: false, address }] });
    assert.equal(adresaPro(['--lan', address], rozhrani), address);
    assert.throws(() => adresaPro(['--lan', address], () => ({})));
    assert.throws(() => adresaPro([address], rozhrani));
  }
  for (const address of ['0.0.0.0', '::', '127.0.0.1', 'localhost', '192.168.1.01', '172.32.0.1', '203.0.113.1']) {
    assert.throws(() => adresaPro(['--lan', address], () => ({ lan: [{ family: 'IPv4', address }] })));
  }
  for (const port of ['0', '80', '1e4', '99999', '']) await assert.rejects(spustit({ port }), /port/);
  const pred = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = 'production';
    await assert.rejects(spustit({ port: 0 }), /vývoj/);
  } finally {
    if (pred === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = pred;
  }
});

test('QR tvoří místní server ze skutečné adresy, bez skriptů, cizích zdrojů a určování cíle hlavičkou', async t => {
  const { url } = await ukazka(t);
  const stranka = await dotaz(url, '/qr', undefined, { 'x-forwarded-host': 'jiny.invalid' });
  assert.equal(stranka.kod, 200);
  assert.match(stranka.hlavicky['content-security-policy'], /default-src 'none'/);
  assert.equal(stranka.hlavicky['cache-control'], 'no-store');
  assert.equal(stranka.hlavicky['access-control-allow-origin'], undefined);
  assert.doesNotMatch(stranka.text, /<script|https:|jiny\.invalid|<link /);
  assert.ok(stranka.text.includes(url));
  const obsah = JSON.stringify({ url, kod: 'DEMO42' });
  const pixely = toQR(obsah);
  const n = Math.sqrt(pixely.length);
  const obrazek = new Uint8Array(pixely.length);
  for (const [, x, y] of stranka.text.matchAll(/M(\d+) (\d+)h1v1h-1z/g)) obrazek[+y * n + +x] = 1;
  assert.deepEqual(obrazek, pixely);
  assert.ok(stranka.text.includes(`viewBox="-4 -4 ${n + 8} ${n + 8}"`));
  assert.equal((await dotaz(url, '/')).text, stranka.text);
  assert.equal((await dotaz(url, '/qr', undefined, { host: 'jiny.invalid' })).kod, 403);
  assert.equal((await dotaz(url, '/qr', undefined, { 'sec-fetch-site': 'cross-site' })).kod, 403);
  assert.equal((await dotaz(url, pripojit, { kod: vzor.kod }, { origin: 'https://jiny.invalid' })).kod, 403);
  assert.equal((await dotaz(url, pripojit, { kod: vzor.kod }, { origin: 'null' })).kod, 403);
});

test('telefon přečte QR a první snímek, plán i události až do dalšího kola', async t => {
  const { url, krok } = await ukazka(t);
  globalThis.__DEV__ = true;
  t.after(() => { delete globalThis.__DEV__; });
  const qr = api.precistQr(JSON.stringify({ url, kod: vzor.kod }), 'navsteva');
  assert.deepEqual(qr, { url, kod: 'DEMO42' });
  const { token, navsteva: ukazkova } = await api.pripojit(qr.url, qr.kod, signal());
  assert.deepEqual(ukazkova, vzor.navsteva);
  const ws = new WebSocket(api.wsAdresa(url, token), { origin: url });
  const zprava = async () => JSON.parse(String((await once(ws, 'message', { signal: signal() }))[0]));
  const prvni = await zprava();
  assert.equal(prvni.typ, 'snapshot');
  assert.equal(precistSnimek(prvni, 'odber').stav, 'ceka');
  for (const u of vzor.udalosti) {
    const prijem = zprava();
    krok();
    const { ts, ...data } = await prijem;
    assert.ok(ts > 0);
    assert.deepEqual(data, u);
  }
  const konec = precistSnimek(await api.navsteva(url, token, signal()), 'odber');
  assert.equal(konec.stav, 'hotovo');
  assert.equal(konec.plan, textPlanu({ divat: 'jinam', pomoc: ['dychat'], ruka: 'maminka' }));
  assert.deepEqual(konec.pripraveno, ['priprava', 'gumicka']);
  assert.deepEqual([konec.strachPred, konec.strachPo], [4, 1]);
  const prijem = zprava();
  krok();
  const novy = await prijem;
  assert.equal(novy.stav, 'ceka');
  assert.equal(novy.plan, null);
  const plan = textPlanu({ divat: 'jinam', pomoc: ['dychat'], ruka: 'bez' });
  const zmena = await api.priprava(url, token, { plan, pripraveno: ['priprava'] }, signal());
  assert.equal(precistSnimek(zmena, 'odber').plan, plan);
  const zavreno = once(ws, 'close', { signal: signal() });
  ws.send('zápis ze zkušebního telefonu');
  assert.equal((await zavreno)[0], 1008);
  assert.equal((await api.navsteva(url, token, signal())).plan, plan);
});

test('uložené údaje patří jedinému připojení a protokol neobsahuje jejich text', async t => {
  const zaznam = t.mock.method(console, 'log', () => {});
  const { url, krok } = await ukazka(t);
  const prvni = JSON.parse((await dotaz(url, pripojit, { kod: 'demo42' })).text);
  const druhy = JSON.parse((await dotaz(url, pripojit, { kod: 'DEMO42' })).text);
  assert.notEqual(prvni.token, druhy.token);
  const a = { authorization: 'Bearer ' + prvni.token };
  const b = { authorization: 'Bearer ' + druhy.token };
  const data = { plan: 'Zkušební přání bez držení za ruku', pripraveno: ['vpich'] };
  const odpoved = await dotaz(url, priprava, data, a);
  assert.equal(odpoved.kod, 200);
  assert.equal(precistSnimek(JSON.parse(odpoved.text), 'odber').plan, data.plan);
  assert.equal(JSON.parse((await dotaz(url, navsteva, undefined, b)).text).plan, null);
  for (const u of vzor.udalosti) {
    krok();
    if (u.typ === 'plan') break;
  }
  const prvniStav = JSON.parse((await dotaz(url, navsteva, undefined, a)).text);
  const druhyStav = JSON.parse((await dotaz(url, navsteva, undefined, b)).text);
  assert.equal(prvniStav.plan, data.plan);
  assert.ok(prvniStav.pripraveno.includes('vpich'));
  assert.ok(!druhyStav.pripraveno.includes('vpich'));
  assert.equal(druhyStav.plan, vzor.udalosti.find(u => u.typ === 'plan').text);
  assert.equal(zaznam.mock.callCount(), 0);
});

test('špatné tělo, neznámé kroky ani nepovolený přístup nezmění snímek', async t => {
  const { url } = await ukazka(t);
  const kod = { kod: vzor.kod };
  assert.equal((await dotaz(url, pripojit, { kod: 'ABC123' })).kod, 404);
  assert.equal((await dotaz(url, pripojit, kod, { 'content-type': 'text/plain' })).kod, 415);
  for (const telo of ['{', null, [], { kod: ['DEMO42'] }, { ...kod, jmeno: 'Test' }, Buffer.from([255])]) {
    assert.equal((await dotaz(url, pripojit, telo)).kod, 400);
  }
  assert.equal((await dotaz(url, pripojit, 'a'.repeat(2049))).kod, 413);
  assert.equal((await dotaz(url, pripojit, 'a'.repeat(2049), { 'content-length': '2049' })).kod, 413);
  assert.equal((await dotaz(url, navsteva)).kod, 401);
  assert.equal((await dotaz(url, priprava, {})).kod, 401);
  const { token } = JSON.parse((await dotaz(url, pripojit, kod)).text);
  assert.equal((await dotaz(url, navsteva, undefined, { authorization: token })).kod, 401);
  const a = { authorization: 'Bearer ' + token };
  for (const telo of [{}, { plan: null }, { plan: 'x'.repeat(201) }, { plan: 'a\nb' },
    { pripraveno: 'vpich' }, { pripraveno: ['gel'] }, { pripraveno: ['vpich', 'vpich'] },
    { plan: 'platný text', pripraveno: [123] }, { pripraveno: [], jmeno: 'Test' }]) {
    assert.equal((await dotaz(url, priprava, telo, a)).kod, 400);
  }
  const stav = JSON.parse((await dotaz(url, navsteva, undefined, a)).text);
  assert.equal(stav.plan, null);
  assert.deepEqual(stav.pripraveno, []);
});

test('přístup má omezenou kapacitu a platnost i pro otevřený WebSocket', async t => {
  const { url, krok } = await ukazka(t);
  const pozvat = () => dotaz(url, pripojit, { kod: vzor.kod });
  const { token } = JSON.parse((await pozvat()).text);
  const adresa = api.wsAdresa(url, token);
  for (const [cil, origin, stav] of [[adresa, 'https://jiny.invalid', 403], [adresa + '0', url, 401]]) {
    const ws = new WebSocket(cil, { origin });
    const [, res] = await once(ws, 'unexpected-response', { signal: signal() });
    assert.equal(res.statusCode, stav);
    res.resume();
  }
  const ws = new WebSocket(adresa);
  await once(ws, 'message', { signal: signal() });
  for (let i = 1; i < 16; i++) assert.equal((await pozvat()).kod, 200);
  assert.equal((await pozvat()).kod, 429);
  const zavreno = once(ws, 'close', { signal: signal() });
  const pozdeji = Date.now() + 16 * 60_000;
  t.mock.method(Date, 'now', () => pozdeji);
  krok();
  assert.equal((await zavreno)[0], 4001);
  assert.equal((await dotaz(url, navsteva, undefined, { authorization: 'Bearer ' + token })).kod, 401);
  assert.equal((await pozvat()).kod, 200);
});
