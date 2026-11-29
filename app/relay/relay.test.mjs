import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import WebSocket from 'ws';
import { vytvorRelay } from './relay.mjs';

const TOKEN = 'testovaci-tunel';
const chybaOdpojeni = { chyba: 'HUGO Centrum není připojené' };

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

test('povolí pouze rodičovské cesty a ověří token tunelu', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const bezTunelu = await fetch(`${relay.http}/api/rodic/navsteva`);
  assert.equal(bezTunelu.status, 503);
  assert.deepEqual(await bezTunelu.json(), chybaOdpojeni);
  assert.equal((await fetch(`${relay.http}/api/navstevy`)).status, 404);
  assert.equal((await fetch(`${relay.http}/api/rodic/pripojit`, { method: 'DELETE' })).status, 405);
  assert.equal((await fetch(`${relay.http}/api/rodic`)).status, 404);
  assert.equal((await fetch(`${relay.http}/api/rodicovske/x`)).status, 404);
  assert.deepEqual(await odmitnuti(relay.socket('/ws/rodic?token=rodic')), [503, chybaOdpojeni]);
  assert.equal((await odmitnuti(relay.socket('/tunel?token=testovaci-tunel')))[0], 401);
  assert.equal((await odmitnuti(relay.socket('/tunel', { 'Relay-Token': 'spatne' })))[0], 401);
});

test('rozliší souběžné HTTP i WS zprávy a předá IP přes stejný tunel', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const tunel = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(tunel, 'open');
  const kanaly = [];
  for (const token of ['prvni', 'druhy']) {
    const otevreni = zprava(tunel);
    const rodic = relay.socket(`/ws/rodic?token=${token}`, { 'X-Forwarded-For': '2001:db8::1' });
    const [req] = await Promise.all([otevreni, once(rodic, 'open')]);
    assert.deepEqual(req, { t: 'ws-otevrit', id: req.id, token, ip: '2001:db8::1' });
    kanaly.push({ id: req.id, rodic });
  }

  const http = [];
  for (const cesta of ['priprava', 'navsteva', 'pripojit']) {
    const prijeti = zprava(tunel);
    const post = cesta !== 'navsteva';
    const odpoved = fetch(`${relay.http}/api/rodic/${cesta}`, {
      method: post ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer test-rodic', 'X-Forwarded-For': '192.0.2.10' },
      body: post ? JSON.stringify({ cesta }) : undefined,
    });
    const req = await prijeti;
    assert.deepEqual(req, {
      t: 'http', id: req.id, metoda: post ? 'POST' : 'GET', cesta: `/api/rodic/${cesta}`,
      autorizace: 'Bearer test-rodic', ip: '192.0.2.10', ...(post ? { telo: { cesta } } : {}),
    });
    http.push({ req, odpoved });
  }
  assert.equal(new Set([...kanaly.map(({ id }) => id), ...http.map(({ req }) => req.id)]).size, 5);

  for (const { req, odpoved } of http.reverse()) {
    tunel.send(JSON.stringify({ t: 'odpoved', id: req.id, status: 202, telo: { cesta: req.cesta } }));
    const res = await odpoved;
    assert.equal(res.status, 202);
    assert.equal(res.headers.get('cache-control'), 'no-store');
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
    rodic.close();
    assert.deepEqual(await zavreno, { t: 'ws-zavrit', id });
  }
});

test('předá libovolnou cestu pod /api/rodic/ (Hugo domů), PUT i s tělem', { timeout: 5000 }, async (t) => {
  const relay = await spust(t);
  const tunel = relay.socket('/tunel', { 'Relay-Token': TOKEN });
  await once(tunel, 'open');
  for (const [metoda, cesta, telo] of [['PUT', 'medvidek/nastaveni', { hlasitost: 60 }], ['POST', 'medvidek/najit', {}], ['GET', 'upozorneni', undefined]]) {
    const prijeti = zprava(tunel);
    const odpoved = fetch(`${relay.http}/api/rodic/${cesta}`, {
      method: metoda, headers: { Authorization: 'Bearer domov', 'X-Forwarded-For': '192.0.2.20' }, body: telo ? JSON.stringify(telo) : undefined,
    });
    const req = await prijeti;
    assert.deepEqual(req, { t: 'http', id: req.id, metoda, cesta: `/api/rodic/${cesta}`, autorizace: 'Bearer domov', ip: '192.0.2.20', ...(telo ? { telo } : {}) });
    tunel.send(JSON.stringify({ t: 'odpoved', id: req.id, status: 200, telo: { ok: true } }));
    assert.equal((await odpoved).status, 200);
  }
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
