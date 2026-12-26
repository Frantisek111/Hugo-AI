import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import WebSocket from 'ws';
import { vytvorRelay } from './relay.mjs';

const TOKEN = randomUUID();
const chybaOdpojeni = { chyba: 'HUGO Centrum není připojené' };
const pozadavky = [
  ['POST', 'pripojit', { kod: 'K7M4QX' }],
  ['GET', 'navsteva'],
  ['POST', 'priprava', { plan: 'Dýchání' }],
  ['POST', 'aktivovat', { kod: 'test', pin: '123456' }],
  ['POST', 'prihlasit', { ucet: 'test', pin: '123456' }],
  ['GET', 'ja'],
  ['GET', 'medvidek'],
  ['GET', 'medvidek/nastaveni'],
  ['PUT', 'medvidek/nastaveni', { jas: 0, hlasitost: 25, jazyk: 'cs' }],
  ['POST', 'medvidek/najit', null],
  ['GET', 'upozorneni'],
  ['POST', 'upozorneni/precteno', { id: 'zprava' }],
];

async function spust(t, timeoutMs) {
  const server = vytvorRelay({ token: TOKEN, timeoutMs });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const adresa = `127.0.0.1:${server.address().port}`;
  const sockety = [];
  t.after(async () => {
    for (const socket of sockety) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
  });
  return {
    http: `http://${adresa}`,
    socket(cesta, headers) {
      const socket = new WebSocket(`ws://${adresa}${cesta}`, { headers });
      sockety.push(socket);
      return socket;
    },
  };
}

async function zprava(socket) {
  const [data] = await once(socket, 'message');
  return JSON.parse(data.toString());
}

function odmitnuti(socket) {
  return new Promise((resolve, reject) => {
    socket.on('error', reject);
    socket.on('open', () => reject(new Error('Neočekávané připojení')));
    socket.on('unexpected-response', (_req, res) => {
      const chunks = [];
      res.on('data', (data) => chunks.push(data));
      res.on('end', () => resolve([res.statusCode, JSON.parse(Buffer.concat(chunks).toString())]));
    });
  });
}

test('odmítne chybějící nebo nepoužitelný klíč tunelu bez jeho vypsání', () => {
  for (const token of ['', ' ', `${randomUUID()}\n`, undefined]) {
    assert.throws(() => vytvorRelay({ token }), { message: 'Nastavte RELAY_TOKEN bez mezer a diakritiky.' });
  }
});

test('povolí pouze rodičovské cesty a ověří token tunelu', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const bezTunelu = await fetch(`${relay.http}/api/rodic/navsteva`);
  assert.equal(bezTunelu.status, 503);
  assert.deepEqual(await bezTunelu.json(), chybaOdpojeni);
  assert.equal((await fetch(`${relay.http}/api/navstevy`)).status, 404);
  assert.equal((await fetch(`${relay.http}/api/rodic/pripojit`)).status, 405);
  assert.deepEqual(await odmitnuti(relay.socket(`/ws/rodic?token=${randomUUID()}`)), [503, chybaOdpojeni]);
  assert.equal((await odmitnuti(relay.socket(`/tunel?token=${TOKEN}`)))[0], 401);
  assert.equal((await odmitnuti(relay.socket('/tunel', { 'Relay-Token': randomUUID() })))[0], 401);
});

test('předběžné dotazy CORS povolí jen metody konkrétní cesty, i bez tunelu', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const adresa = `${relay.http}/api/rodic`;
  for (const [metoda, cesta] of pozadavky) {
    const r = await fetch(`${adresa}/${cesta}`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://rodic.example', 'Access-Control-Request-Method': metoda },
    });
    assert.equal(r.status, 204);
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(r.headers.get('access-control-allow-headers'), 'Authorization, Content-Type');
    const metody = pozadavky.filter(([, c]) => c === cesta).map(([m]) => m);
    assert.equal(r.headers.get('access-control-allow-methods'), metody.join(', '));
    for (const method of ['GET', 'POST', 'PUT', 'DELETE'].filter((m) => !metody.includes(m))) {
      assert.equal((await fetch(`${adresa}/${cesta}`, { method })).status, 405, `${method} ${cesta}`);
    }
  }
  assert.equal((await fetch(`${adresa}/ja`, { method: 'OPTIONS', headers: { 'Access-Control-Request-Method': 'PUT' } })).status, 405);
  for (const cesta of ['nova', 'ja/', 'medvidek/prikaz', 'upozorneni/precteno/id']) {
    for (const method of ['GET', 'OPTIONS']) assert.equal((await fetch(`${adresa}/${cesta}`, { method })).status, 404);
  }
});

test('neplatný JSON, poškozené znaky a nadměrné tělo nepředá Centru', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const tunel = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(tunel, 'open');
  const dalsi = zprava(tunel);
  for (const [method, cesta] of [['PUT', 'medvidek/nastaveni'], ['POST', 'upozorneni/precteno']]) {
    const url = `${relay.http}/api/rodic/${cesta}`;
    if (method === 'PUT') assert.equal((await fetch(url, { method })).status, 400);
    for (const body of ['{', '[]', 'null', Buffer.from('{"id":"\xff"}', 'latin1')]) {
      const r = await fetch(url, { method, body });
      assert.equal(r.status, 400);
      assert.equal(r.headers.get('cache-control'), 'no-store');
    }
    assert.equal((await fetch(url, { method, body: 'x'.repeat(16 * 1024 + 1) })).status, 413);
  }
  tunel.send(JSON.stringify({ t: 'ping' }));
  assert.deepEqual(await dalsi, { t: 'pong' });
});

test('rozliší souběžné HTTP i WS zprávy a předá IP přes stejný tunel', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const tunel = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(tunel, 'open');
  const kanaly = [];
  for (const token of [randomUUID(), randomUUID()]) {
    const otevreni = zprava(tunel);
    const rodic = relay.socket(`/ws/rodic?token=${token}`, { 'X-Forwarded-For': '2001:db8::1' });
    const [req] = await Promise.all([otevreni, once(rodic, 'open')]);
    assert.deepEqual(req, { t: 'ws-otevrit', id: req.id, token, ip: '2001:db8::1' });
    kanaly.push({ id: req.id, rodic });
  }

  const http = [];
  for (const [metoda, cesta, telo] of pozadavky) {
    const prijeti = zprava(tunel);
    const autorizace = `Bearer ${randomUUID()}`;
    const odpoved = fetch(`${relay.http}/api/rodic/${cesta}`, {
      method: metoda,
      headers: { Authorization: autorizace, 'X-Forwarded-For': '192.0.2.10' },
      body: telo == null ? undefined : JSON.stringify(telo),
    });
    const req = await prijeti;
    assert.deepEqual(req, {
      t: 'http', id: req.id, metoda, cesta: `/api/rodic/${cesta}`,
      autorizace, ip: '192.0.2.10', ...(metoda !== 'GET' ? { telo } : {}),
    });
    http.push({ req, odpoved });
  }
  assert.equal(new Set([...kanaly.map(({ id }) => id), ...http.map(({ req }) => req.id)]).size, kanaly.length + pozadavky.length);

  for (const { req, odpoved } of http.reverse()) {
    tunel.send(JSON.stringify({ t: 'odpoved', id: req.id, status: 202, telo: { cesta: req.cesta } }));
    const res = await odpoved;
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    assert.equal(res.headers.get('access-control-allow-origin'), '*');
    assert.deepEqual(await res.json(), { cesta: req.cesta });
  }
  for (const { id, rodic } of kanaly.reverse()) {
    const snapshot = zprava(rodic);
    tunel.send(JSON.stringify({ t: 'ws-zprava', id, data: { typ: 'snapshot', id } }));
    assert.deepEqual(await snapshot, { typ: 'snapshot', id });
    const zpravaRodice = zprava(tunel);
    rodic.send(JSON.stringify({ typ: 'test', id }));
    assert.deepEqual(await zpravaRodice, { t: 'ws-zprava', id, data: { typ: 'test', id } });
    const zavreno = zprava(tunel);
    if (id === kanaly[0].id) {
      const odpojeno = once(rodic, 'close');
      rodic.send('{');
      assert.equal((await odpojeno)[0], 1007);
    } else rodic.close();
    assert.deepEqual(await zavreno, { t: 'ws-zavrit', id });
  }
});

test('výměna tunelu ukončí čekající požadavky a pozdní zprávy nedostane nový rodič', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const stary = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(stary, 'open');
  const prvni = zprava(stary);
  const rodic = relay.socket(`/ws/rodic?token=${randomUUID()}`);
  const puvodni = await prvni;
  const konec = once(rodic, 'close');
  const dotaz = zprava(stary);
  const cekajici = fetch(`${relay.http}/api/rodic/ja`);
  await dotaz;
  const novy = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(novy, 'open');
  assert.equal((await konec)[0], 1012);
  assert.equal((await cekajici).status, 503);

  const druhe = zprava(novy);
  const telefon = relay.socket(`/ws/rodic?token=${randomUUID()}`);
  const { id } = await druhe;
  const prijato = zprava(telefon);
  novy.send(JSON.stringify({ t: 'ws-zprava', id: puvodni.id, data: { typ: 'stará' } }));
  novy.send(JSON.stringify({ t: 'ws-zavrit', id: puvodni.id }));
  novy.send(JSON.stringify({ t: 'ws-zprava', id, data: { typ: 'stav' } }));
  assert.deepEqual(await prijato, { typ: 'stav' });
  const odpojeni = once(telefon, 'close');
  novy.send(JSON.stringify({ t: 'ws-zavrit', id, duvod: 'interní údaj' }));
  const [kod, duvod] = await odpojeni;
  assert.equal(kod, 4001);
  assert.equal(duvod.toString(), 'Přístup skončil.');
});

test('čekající HTTP požadavek skončí 504 při vypršení nebo 503 při odpojení', { timeout: 5000 }, async (t) => {
  const relay = await spust(t, 100);
  const tunel = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(tunel, 'open');
  const cesta = `${relay.http}/api/rodic/navsteva`;
  assert.equal((await fetch(cesta)).status, 504);
  const prijeti = zprava(tunel);
  const cekajici = fetch(cesta);
  await prijeti;
  tunel.terminate();
  const odpojeno = await cekajici;
  assert.equal(odpojeno.status, 503);
  assert.deepEqual(await odpojeno.json(), chybaOdpojeni);
});
