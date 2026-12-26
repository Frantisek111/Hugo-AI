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

test('otevřená návštěva po restartu ověří totožnost i původní připojení před čtením historie', { timeout: 75_000 }, async (t) => {
  const zaznam = [];
  const rok = new Date().getUTCFullYear() - 7;
  const dite = { resourceType: 'Patient', id: 'Pt-1234', active: true, name: [{ given: ['Žofie'] }], birthDate: rok + '-01-01' };
  const fhir = createServer((req, res) => {
    zaznam.push([req.method, req.url]);
    if (req.method !== 'POST' || !/^\/(r4|druhy)\/[A-Za-z]+\/_search$/.test(req.url)) return res.writeHead(405).end('{}');
    const entry = req.url.endsWith('/Patient/_search') ? [{ resource: dite }] : [];
    res.setHeader('content-type', 'application/fhir+json');
    res.end(JSON.stringify({ resourceType: 'Bundle', type: 'searchset', total: entry.length, entry }));
  });
  fhir.listen(0, '127.0.0.1');
  await once(fhir, 'listening');
  t.after(() => new Promise((ok) => fhir.close(ok)));
  const oddeleni = 'Ultrazvuk';
  const adresa = 'http://127.0.0.1:' + fhir.address().port;
  const nastaveni = {
    IRIS_ENABLED: '1', IRIS_ODDELENI: oddeleni, IRIS_USER: 'uzivatel-test', IRIS_PASS: 'zkusebni-hodnota',
    IRIS_FHIR_URL: adresa + '/r4',
  };
  const ucet = { osobni_cislo: 'ukazka', heslo: 'Ukazkove-heslo-99' };
  async function otevrit(restart, volby = nastaveni) {
    const server = await spustit(t, volby, { restart });
    assert.equal(server.kod, null, server.log());
    const prihlasit = await fetch(server.api + '/api/ucet/' + (restart ? 'prihlasit' : 'prvni-spravce'), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10_000),
      body: JSON.stringify(restart ? ucet : { ...ucet, jmeno: 'Test Centra', heslo2: ucet.heslo }),
    });
    assert.equal(prihlasit.status, 200);
    const cookie = prihlasit.headers.get('set-cookie').split(';')[0];
    const volat = async (cesta, telo, kod = 200) => {
      const r = await fetch(server.api + '/api/' + cesta, {
        method: telo ? 'POST' : 'GET', signal: AbortSignal.timeout(10_000),
        headers: { cookie, ...(telo && { 'Content-Type': 'application/json' }) },
        body: telo ? JSON.stringify(telo) : undefined,
      });
      assert.equal(r.status, kod, cesta + ' – neočekávaná odpověď Centra');
      return r.json();
    };
    return { server, volat };
  }
  const prvni = await otevrit();
  const dotaz = { hledat: 'Žofie', oddeleni, narozeni: dite.birthDate };
  const vyber = (await prvni.volat('iris/pacienti', dotaz)).pacienti[0];
  const nova = {
    jmeno: vyber.jmeno, vek: String(vyber.vek), vysetreni: 'uzv', oddeleni,
    fhir_patient: vyber.id, fhir_vyber: vyber.fhir_vyber,
  };
  const n = await prvni.volat('navstevy', nova);
  assert.equal(n.stav, 'ceka');
  assert.equal(n.fhir_patient, dite.id);
  assert.doesNotMatch(JSON.stringify(n), /fhir_vyber|vazba|narozeni/);
  await prvni.volat('navstevy', nova, 409);
  const odkaz = { patient: dite.id, navsteva: n.id };
  assert.deepEqual(await prvni.volat('iris/historie', odkaz), []);
  await prvni.server.ukoncit();
  const ulozeno = await readFile(path.join(prvni.server.data, 'navstevy.jsonl'), 'utf8');
  assert.match(ulozeno, /"vazba":"v1\./);
  assert.equal(ulozeno.includes(dite.birthDate), false);
  assert.equal(ulozeno.includes(vyber.fhir_vyber), false);

  const obnova = await otevrit(prvni.server);
  const navstevy = await obnova.volat('navstevy?stav=ceka');
  assert.equal(navstevy.length, 1);
  assert.doesNotMatch(JSON.stringify(navstevy), /vazba|narozeni|fhir_vyber/);
  assert.deepEqual(await obnova.volat('iris/historie', odkaz), []);
  const profil = await obnova.volat('iris/profil', { ...odkaz, vysetreni: 'uzv' });
  assert.equal(profil.zpusob, 'sablona');
  assert.equal(JSON.stringify(profil).includes(dite.birthDate), false);
  assert.ok(zaznam.some(([, cesta]) => cesta === '/r4/Encounter/_search'));
  assert.ok(zaznam.every(([metoda, cesta]) => metoda === 'POST' && /^\/r4\/[A-Za-z]+\/_search$/.test(cesta)));
  zaznam.length = 0;
  dite.birthDate = rok + '-01-02';
  await obnova.volat('iris/historie', odkaz, 409);
  assert.deepEqual(zaznam, [['POST', '/r4/Patient/_search']]);
  await obnova.server.ukoncit();

  // Stejný identifikátor i dítě na jiné adrese nezakládají oprávnění k původní návštěvě.
  zaznam.length = 0;
  dite.birthDate = dotaz.narozeni;
  const jina = await otevrit(obnova.server, { ...nastaveni, IRIS_FHIR_URL: adresa + '/druhy' });
  await jina.volat('iris/historie', odkaz, 409);
  await jina.volat('iris/profil', odkaz, 409);
  assert.deepEqual(zaznam, []);
  const druhe = (await jina.volat('iris/pacienti', dotaz)).pacienti[0];
  assert.equal(druhe.id, dite.id);
  zaznam.length = 0;
  await jina.volat('iris/historie', odkaz, 409);
  await jina.volat('iris/profil', { ...odkaz, fhir_vyber: druhe.fhir_vyber }, 409);
  assert.deepEqual(zaznam, []);
  for (const { server } of [prvni, obnova, jina]) {
    assert.doesNotMatch(server.log(), /Žofie|Pt-1234|zkusebni-hodnota/);
  }
});
