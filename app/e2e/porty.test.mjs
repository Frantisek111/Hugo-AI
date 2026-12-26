import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';
import test from 'node:test';
import { overitPorty, porty } from './porty.mjs';

test('prohlížeč, API a simulátor se přesunou současně', () => {
  assert.deepEqual(porty(), { web: 5193, api: 8797, brana: 3021 });
  assert.deepEqual(porty(''), porty());
  assert.deepEqual(porty('10000'), { web: 10000, api: 10001, brana: 10002 });
  assert.deepEqual(porty('65533'), { web: 65533, api: 65534, brana: 65535 });
  for (const vstup of ['0', '8787', '09999', '65534', '12345.0', '5e4', ' 51000', 'localhost:5193']) {
    assert.throws(() => porty(vstup), /HUGO_E2E_PORT/);
  }
});

test('obsazený port zastaví přípravu bez odeslání požadavku a uvolní první port', async t => {
  async function otevrit() {
    const server = createServer();
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => new Promise(ok => server.close(ok)));
    return server;
  }
  const puvodni = await otevrit();
  const druhy = await otevrit();
  const web = puvodni.address().port;
  const api = druhy.address().port;
  let spojeni = 0;
  druhy.on('connection', socket => { spojeni++; socket.destroy(); });
  await new Promise(ok => puvodni.close(ok));
  await assert.rejects(overitPorty({ web, api, brana: 0 }), new RegExp(String(api)));
  puvodni.listen(web, '127.0.0.1');
  await once(puvodni, 'listening');
  assert.equal(spojeni, 0);
});
