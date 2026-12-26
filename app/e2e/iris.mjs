/**
 * Spuštěné Centrum s přístupem k místnímu náhradnímu FHIR. Testujeme i přechod ze staré instalace
 * se srozumitelným důkazem na straně příjemce. Žádné skutečné přístupové údaje ani spojení do sítě.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import test from 'node:test';
import { setTimeout as cekat } from 'node:timers/promises';
import { spustit } from './spustit-centrum.mjs';

test('před připojením odmítne oddělení mimo nastavení bez zveřejnění názvu nebo hesla', { timeout: 45_000 }, async (t) => {
  const server = await spustit(t, {
    IRIS_ENABLED: '1', IRIS_ODDELENI: 'Nezobrazovat', IRIS_USER: 'uzivatel-test', IRIS_PASS: 'Nezobrazovat',
    IRIS_FHIR_URL: 'http://127.0.0.1:52773/r4',
  });
  assert.equal(server.kod, 1, server.log());
  assert.match(server.log(), /IRIS_ODDELENI/);
  assert.doesNotMatch(server.log(), /Nezobrazovat|127\.0\.0\.1|HUGO Centrum běží/);
});

test('nemocniční připojení čte FHIR na vyžádání, ani po přechodu ze starší verze nic neodešle', { timeout: 65_000 }, async (t) => {
  const zaznam = [];
  const fhir = createServer((req, res) => {
    zaznam.push([req.method, req.url]);
    res.setHeader('content-type', 'application/fhir+json');
    if (req.method === 'GET' && req.url === '/r4/metadata') {
      res.end(JSON.stringify({ resourceType: 'CapabilityStatement', fhirVersion: '4.0.1' }));
    } else if (req.method === 'POST' && req.url === '/r4/Patient/_search') {
      res.end(JSON.stringify({ resourceType: 'Bundle', type: 'searchset', total: 0, entry: [] }));
    } else {
      res.writeHead(405).end('{}');
    }
  });
  fhir.listen(0, '127.0.0.1');
  await once(fhir, 'listening');
  t.after(() => new Promise((ok) => fhir.close(ok)));
  const oddeleni = 'Ultrazvuk';
  const citlive = 'pouze-synteticky-priklad';
  const starsi = {
    'fhir-fronta.json': JSON.stringify([{ id: 'puvodni', klic: 'encounter:priklad', zdroj: { text: citlive } }]),
    'fhir-mapa.json': '{"neuplny":',
  };
  const server = await spustit(t, {
    IRIS_ENABLED: '1', IRIS_ODDELENI: oddeleni, IRIS_USER: 'uzivatel-test', IRIS_PASS: citlive,
    IRIS_FHIR_URL: 'http://127.0.0.1:' + fhir.address().port + '/r4',
  }, {
    async priprav(dir) {
      for (const [jmeno, obsah] of Object.entries(starsi)) await writeFile(path.join(dir, jmeno), obsah);
    },
  });
  assert.equal(server.kod, null, server.log());
  let cookie;
  const volat = (cesta, telo) => fetch(server.api + cesta, {
    method: telo ? 'POST' : 'GET', signal: AbortSignal.timeout(10_000),
    headers: { ...(cookie && { cookie }), ...(telo && { 'Content-Type': 'application/json' }) },
    body: telo ? JSON.stringify(telo) : undefined,
  });
  const heslo = 'Ukazkove-heslo-99';
  const spravce = await volat('/api/ucet/prvni-spravce', { jmeno: 'Test Centra', osobni_cislo: 'ukazka', heslo, heslo2: heslo });
  assert.equal(spravce.status, 200);
  cookie = spravce.headers.get('set-cookie').split(';')[0];
  const stav = await volat('/api/iris/stav');
  assert.equal(stav.status, 200);
  const info = await stav.json();
  assert.equal(info.rezim, 'cteni');
  assert.equal(info.demo, false);
  assert.deepEqual(info.operace, []);
  assert.equal(JSON.stringify(info).includes(citlive), false);
  for (const cesta of ['/api/iris/seed', '/api/iris/operace/puvodni/znovu']) {
    assert.equal((await volat(cesta, {})).status, 403);
  }
  // Zachytit i bývalou automatickou kontrolu, která se spouštěla tři sekundy po startu.
  await cekat(3250);
  assert.deepEqual(zaznam, []);
  const odpoved = await volat('/api/iris/test', {});
  assert.equal(odpoved.status, 200);
  const overeni = await odpoved.json();
  assert.equal(overeni.fhir.ok, true);
  assert.equal('sql' in overeni, false);
  const hledani = await volat('/api/iris/pacienti', { hledat: 'Emílie', oddeleni });
  assert.equal(hledani.status, 200);
  assert.deepEqual((await hledani.json()).pacienti, []);
  await server.ukoncit();
  assert.deepEqual(zaznam, [['GET', '/r4/metadata'], ['POST', '/r4/Patient/_search']]);
  assert.equal((await readdir(server.data)).includes('iris-ukazka'), false);
  assert.equal(server.log().includes(citlive), false);
  assert.equal(server.log().includes('Emílie'), false);
  for (const [jmeno, obsah] of Object.entries(starsi)) {
    assert.equal(await readFile(path.join(server.data, jmeno), 'utf8'), obsah);
  }
});
