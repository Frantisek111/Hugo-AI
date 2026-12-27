import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { appState, disk, dotazy, klic, klicenka, krok, oznameni, pozadi, sit, TestSocket, zpozdeni } from './nativni';
import { adresaCentra, keKontrole, precistQr, upravitKod } from '../src/net/api';
import { odpojit, obnovitSpojeni, odeslatPripravu, pripojitKodem, sdiletPripravu, spustit, stavNavstevy, zapnoutDemo, zastavit, zastavitSdileni } from '../src/net/zive';
import { dokoncitKrok, nacist, smazatVse, ulozitPlan, ziskat, zmenit } from '../src/store/store';

const server = 'https://centrum.test';
const navsteva = { jmeno: 'Ema', vysetreni: 'odber', vek: '6', stav: 'ceka', cas: null };
const par = (jmeno = 'Ema', vysetreni = 'odber') => Response.json({
  navsteva: { ...navsteva, jmeno, vysetreni }, token: 'test-' + jmeno,
});
const stav = () => Response.json({ stav: 'ceka', plan: null, pripraveno: [], max: null, udalosti: [] });
const odeslane = () => dotazy.filter((d) => d.url.endsWith('/priprava'));
const posledni = () => TestSocket.vsechny.at(-1)!;
async function pripojit() {
  await pripojitKodem(server, 'ABC234');
  await krok();
  posledni().onopen?.();
}

beforeEach(async () => {
  await smazatVse();
  appState.currentState = 'active';
  oznameni.length = 0;
  sit((url) => url.endsWith('/pripojit') ? par() : stav());
});
afterEach(async () => { await odpojit(); });

test('připojení bez podporované lekce odznačí minulou volbu, pokrok ponechá jen na telefonu', async () => {
  for (const typ of ['', 'jine', 'nezname']) {
    zmenit(() => ({ vysetreni: 'odber' }));
    dokoncitKrok('odber', 'priprava');
    sit((url) => url.endsWith('/pripojit') ? par('Jitka', typ) : stav());
    await pripojit();
    assert.equal(ziskat().navsteva?.vysetreni, typ);
    assert.equal(ziskat().vysetreni, null);
    assert.deepEqual(ziskat().hotovo.odber, ['priprava']);
    sdiletPripravu(ziskat().vazba!);
    await krok();
    assert.equal(ziskat().sdileni, false);
    assert.equal(odeslane().length, 0);
    await odpojit();
  }
});

test('kódy s pomlčkou a správný druh QR, adresy bez přihlašovacích údajů', () => {
  assert.deepEqual(precistQr('abc-234'), { kod: 'ABC234' });
  assert.deepEqual(precistQr('234567'), { kod: '234567' });
  assert.deepEqual(precistQr(JSON.stringify({ url: 'https://centrum.test/', kod: 'xyz-234', typ: 'domov' })), {
    url: server, kod: 'XYZ234', typ: 'domov',
  });
  for (const url of ['http://centrum.test', 'https://uzivatel@centrum.test', 'https://centrum.test#fragment',
    'https://centrum.test:90000', 'http://10.2.3.4.example.org', 'https://centrum.test?x=1', 'http://127.0.0.555']) {
    assert.equal(adresaCentra(url), null);
    assert.equal(precistQr(JSON.stringify({ url, kod: 'ABC234' })), null);
  }
  assert.equal(adresaCentra('http://192.168.10.3:3001/'), null);
  assert.equal(adresaCentra('http://192.168.10.3:3001/', true), 'http://192.168.10.3:3001');
  assert.equal(adresaCentra('http://centrum.test', true), null);
  assert.equal(adresaCentra('https://centrum.test/rodice'), server + '/rodice');
  assert.equal(precistQr(JSON.stringify({ url: server, kod: 'ABC234', typ: 'domov' }), 'navsteva'), null);
  assert.equal(precistQr(JSON.stringify({ url: server, kod: 'ABC234' }), 'domov'), null);
  assert.equal(precistQr('ABC-234', 'domov')?.kod, 'ABC234');
});

test('ruční kód i QR zachovají celý vstup a odmítnutí nenahradí probíhající návštěvu', async () => {
  assert.equal(upravitKod(' a-b '), 'AB');
  assert.equal(keKontrole(server, 'abc234'.padEnd(20))?.kod, 'ABC234');
  await pripojit();
  await krok();
  const pred = ziskat().navsteva;
  const spojeni = posledni();
  const pocet = dotazy.length;
  const ulozeno = klicenka.get('hugo_rodic_token');
  assert.ok(pred && ulozeno);
  for (const kod of ['ABC234'.padEnd(21), 'ABC234'.padEnd(16) + 'X', 'Aß234', 'AſC234', 'ABC23', 'ABC2345']) {
    assert.equal(keKontrole(server, kod), null);
    assert.equal(precistQr(kod), null);
    assert.equal(precistQr(JSON.stringify({ url: server, kod }), 'navsteva'), null);
    assert.equal(precistQr(JSON.stringify({ url: server, kod, typ: 'domov' }), 'domov'), null);
    await assert.rejects(pripojitKodem(server, kod), /Zadejte šest znaků/);
  }
  assert.equal(dotazy.length, pocet);
  assert.equal(ziskat().navsteva, pred);
  assert.equal(klicenka.get('hugo_rodic_token'), ulozeno);
  assert.equal(posledni(), spojeni);
});

test('ruční kód ani neúplná pozvánka nemají výchozí cíl', async () => {
  assert.equal(ziskat().server, '');
  assert.equal(keKontrole('', 'ABC234'), null);
  assert.equal(keKontrole(server, 'ABC'), null);
  for (const adresa of ['https://.', 'https://a..test', 'https://a.test..', 'https://-vadna.test', 'https://jmeno@centrum.test']) {
    assert.equal(keKontrole(adresa, 'ABC234'), null);
  }
  assert.deepEqual(keKontrole('https://Centrum.Test/', 'abc-234'), { url: server, kod: 'ABC234' });
  assert.equal(dotazy.length, 0);
  await pripojit();
  await odpojit();
  assert.equal(ziskat().server, '');
  const pocet = dotazy.length;
  await assert.rejects(pripojitKodem(ziskat().server, 'DEF567'), /adresu centra/);
  assert.equal(dotazy.length, pocet);
});

test('úplné jméno serveru s koncovou tečkou platí i při obnově téže návštěvy', async () => {
  const url = 'https://rodice.nemocnice.test.';
  const kod = 'ABC234';
  assert.deepEqual(precistQr(JSON.stringify({ url, kod }), 'navsteva'), { url, kod });
  assert.deepEqual(keKontrole(url + '/', kod), { url, kod });
  await pripojitKodem(url, kod);
  await krok();
  const puvodni = posledni();
  assert.equal(puvodni.url, 'wss://rodice.nemocnice.test./ws/rodic?token=test-Ema');
  zastavit();
  await nacist();
  spustit();
  await krok();
  assert.equal(ziskat().server, url);
  assert.notEqual(posledni(), puvodni);
  assert.equal(posledni().url, puvodni.url);
  assert.ok(dotazy.every((d) => d.url.startsWith(url + '/')));
});

test('přepnutí aplikace během připojování zruší pokus i po rychlém návratu', async () => {
  const pozde = zpozdeni();
  sit(() => pozde.ceka);
  const ceka = pripojitKodem(server, 'ABC234');
  assert.equal(dotazy.length, 1);
  appState.zmenit('background');
  assert.equal(dotazy[0].init.signal?.aborted, true);
  await pripojitKodem(server, 'DEF567');
  assert.equal(dotazy.length, 1);
  appState.zmenit('active');
  pozde.vyresit(par());
  assert.equal(await ceka, undefined);
  assert.equal(ziskat().navsteva, null);
  assert.equal(klicenka.has('hugo_rodic_token'), false);
  assert.equal(TestSocket.vsechny.length, 0);
  assert.equal(pozadi.size, 0);
});

test('při obnově návštěvy bez původní adresy se starý token nikam nepošle', async () => {
  disk.set(klic, JSON.stringify({
    navsteva, sdileni: true, fronta: { pripraveno: ['priprava'] },
    hugoDoma: { ucet: 'rodina', server: 'https://doma.test' },
  }));
  klicenka.set('hugo_rodic_token', 'puvodni');
  await nacist();
  spustit();
  await krok();
  assert.equal(dotazy.length, 0);
  assert.equal(TestSocket.vsechny.length, 0);
  assert.equal(klicenka.has('hugo_rodic_token'), false);
  assert.equal(ziskat().navsteva, null);
  assert.equal(ziskat().fronta, null);
  assert.equal(stavNavstevy().chyba, 'vyprselo');
  assert.deepEqual(ziskat().hugoDoma, { ucet: 'rodina', server: 'https://doma.test' });
});

test('bez adresy zahodí i připravenou frontu s platnou vazbou a ponechá domácí účet', async () => {
  const vazba = 'vazba-navstevy';
  const hugoDoma = { ucet: 'rodina', server: 'https://doma.test' };
  const fronta = { pripraveno: ['priprava'] };
  disk.set(klic, JSON.stringify({
    navsteva, vazba, sdileni: true, hotovo: { odber: ['priprava'] }, fronta, hugoDoma,
  }));
  klicenka.set('hugo_rodic_token', JSON.stringify({ token: 'puvodni', server, vazba }));
  await nacist();
  assert.deepEqual(ziskat().fronta, fronta);
  assert.equal(ziskat().sdileni, true);
  spustit();
  await krok();
  assert.equal(dotazy.length, 0);
  assert.equal(TestSocket.vsechny.length, 0);
  assert.equal(klicenka.has('hugo_rodic_token'), false);
  assert.equal(ziskat().fronta, null);
  assert.equal(ziskat().sdileni, false);
  assert.deepEqual(ziskat().hotovo.odber, ['priprava']);
  assert.deepEqual(ziskat().hugoDoma, hugoDoma);
});

test('sledování funguje bez sdílení, souhlas posílá jen uloženou přípravu tohoto vyšetření', async () => {
  dokoncitKrok('odber', 'priprava');
  dokoncitKrok('ekg', 'nalepky');
  ulozitPlan({ divat: 'jinam', pomoc: ['dychat'], ruka: 'maminka' });
  await pripojit();
  posledni().prijmout({ typ: 'max', online: true });
  assert.equal(stavNavstevy().max?.online, true);
  assert.equal(odeslane().length, 0);
  sdiletPripravu('stará návštěva');
  assert.equal(odeslane().length, 0);
  sdiletPripravu(ziskat().vazba!);
  await krok();
  assert.deepEqual(JSON.parse(String(odeslane()[0].init.body)), {
    plan: 'chce koukat jinam, dýchat s Hugem a držet za ruku maminku', pripraveno: ['priprava'],
  });
  assert.equal(new Headers(odeslane()[0].init.headers).get('authorization'), 'Bearer test-Ema');
  assert.equal(ziskat().fronta, null);
  assert.doesNotMatch(disk.get(klic)!, /test-Ema|Ema/);
  dokoncitKrok('uzv', 'priprava');
  assert.equal(ziskat().fronta, null);
  zmenit(() => ({ vysetreni: 'uzv' }));
  ulozitPlan({ divat: 'divat', pomoc: ['medvidek'], ruka: 'tatinek' });
  dokoncitKrok('odber', 'gumicka');
  assert.deepEqual(ziskat().fronta, { pripraveno: ['priprava', 'gumicka'] });
  zastavitSdileni();
  dokoncitKrok('odber', 'vpich');
  assert.equal(ziskat().fronta, null);
});

test('výpadek zachová frontu až do obnovení aplikace, nové změny počkají na probíhající zápis', async () => {
  const prvni = zpozdeni();
  let pocet = 0;
  sit((url) => {
    if (url.endsWith('/pripojit')) return par();
    if (url.endsWith('/priprava')) {
      pocet++;
      if (pocet === 1) return Response.json({}, { status: 503 });
      if (pocet === 2) return prvni.ceka;
      return Response.json({ ok: true });
    }
    return stav();
  });
  dokoncitKrok('odber', 'priprava');
  await pripojit();
  sdiletPripravu(ziskat().vazba!);
  await krok();
  assert.deepEqual(ziskat().fronta?.pripraveno, ['priprava']);
  zastavit();
  await nacist();
  assert.equal(ziskat().sdileni, true);
  spustit();
  await krok();
  dokoncitKrok('odber', 'gumicka');
  void odeslatPripravu();
  assert.equal(pocet, 2);
  prvni.vyresit(Response.json({ ok: true }));
  await krok();
  assert.equal(pocet, 3);
  assert.deepEqual(JSON.parse(String(odeslane().at(-1)?.init.body)).pripraveno, ['priprava', 'gumicka']);
  assert.equal(ziskat().fronta, null);
});

test('pozdní zápis s 409 ukončí sdílení, načte výsledek a zachová přístup ke čtení', async () => {
  const zapis = zpozdeni();
  const snimek = zpozdeni();
  let cteni = 0;
  sit((url) => {
    if (url.endsWith('/pripojit')) return par();
    if (url.endsWith('/priprava')) return zapis.ceka;
    return ++cteni === 1 ? stav() : snimek.ceka;
  });
  dokoncitKrok('odber', 'priprava');
  await pripojit();
  const vazba = ziskat().vazba!;
  const spojeni = posledni();
  sdiletPripravu(vazba);
  dokoncitKrok('odber', 'gumicka');
  zapis.vyresit(Response.json({ chyba: 'Hotovo' }, { status: 409 }));
  await krok();
  assert.equal(cteni, 2);
  assert.equal(stavNavstevy().stav, 'hotovo');
  assert.equal(stavNavstevy().odesilam, false);
  assert.equal(ziskat().sdileni, false);
  assert.equal(ziskat().fronta, null);
  assert.equal(ziskat().vazba, vazba);
  assert.equal(spojeni.zavreny, false);
  assert.equal(klicenka.size, 1);
  sdiletPripravu(vazba);
  assert.equal(odeslane().length, 1);
  snimek.vyresit(Response.json({ ...navsteva, stav: 'hotovo', strach_po: 0, krok: 'hotovo', plan: { text: 'hotový plán' } }));
  await krok();
  assert.equal(stavNavstevy().strachPo, 0);
  assert.equal(stavNavstevy().plan, 'hotový plán');
  assert.equal(stavNavstevy().pozdniZmena, true);
  assert.deepEqual(ziskat().hotovo.odber, ['priprava', 'gumicka']);
  spojeni.close(4001);
  await krok();
  assert.equal(stavNavstevy().pozdniZmena, false);
  assert.equal(klicenka.size, 0);
  assert.equal(ziskat().navsteva, null);
});

test('zneplatněný přístup při zápisu s 401 smaže token návštěvy i frontu', async () => {
  sit((url) => url.endsWith('/pripojit') ? par()
    : url.endsWith('/priprava') ? Response.json({}, { status: 401 }) : stav());
  dokoncitKrok('odber', 'priprava');
  await pripojit();
  sdiletPripravu(ziskat().vazba!);
  await krok();
  assert.equal(stavNavstevy().chyba, 'vyprselo');
  assert.equal(ziskat().navsteva, null);
  assert.equal(ziskat().fronta, null);
  assert.equal(klicenka.size, 0);
  assert.equal(pozadi.size, 0);
});

test('po výměně návštěvy se ignoruje starý WebSocket, 401 i potvrzení a nový token se zachová', async () => {
  const pozde = zpozdeni();
  sit((url) => {
    if (url.endsWith('/pripojit')) return url.startsWith(server) ? par() : par('Alex', 'ekg');
    if (url.endsWith('/priprava')) return pozde.ceka;
    return stav();
  });
  await pripojit();
  const stary = posledni();
  const puvodni = ziskat().vazba!;
  dokoncitKrok('odber', 'priprava');
  sdiletPripravu(puvodni);
  await pripojitKodem('https://druhe.test', 'DEF567');
  await krok();
  assert.equal(stary.zavreny, true);
  stary.onopen?.();
  stary.prijmout({ typ: 'hotovo', text: 'z minulé návštěvy' });
  stary.close(4001);
  pozde.vyresit(Response.json({}, { status: 401 }));
  sdiletPripravu(puvodni);
  await krok();
  assert.equal(ziskat().navsteva?.jmeno, 'Alex');
  assert.equal(ziskat().fronta, null);
  assert.equal(ziskat().sdileni, false);
  assert.equal(odeslane().length, 1);
  assert.equal(pozadi.size, 1);
  assert.equal(stavNavstevy().hotovo, null);
  assert.equal(ziskat().nalepky.includes('statecny'), false);
  assert.equal(posledni().url, 'wss://druhe.test/ws/rodic?token=test-Alex');
  assert.equal(new Headers(dotazy.at(-1)?.init.headers).get('authorization'), 'Bearer test-Alex');
});

test('starší načtení během obnovy nesmí schovat právě přijatý plán a dokončené kroky', async () => {
  const pozde = zpozdeni();
  let pokusy = 0;
  sit((url) => {
    if (url.endsWith('/pripojit')) return par();
    if (url.endsWith('/priprava')) return ++pokusy === 1 ? Response.json({}, { status: 503 }) : pozde.ceka;
    return stav();
  });
  dokoncitKrok('odber', 'priprava');
  await pripojit();
  sdiletPripravu(ziskat().vazba!);
  await krok();
  obnovitSpojeni();
  await krok();
  pozde.vyresit(Response.json({
    stav: 'ceka', plan: { text: 'počítá do deseti' }, pripraveno: [{ krok: 'priprava' }],
  }));
  await krok();
  assert.equal(ziskat().fronta, null);
  assert.equal(stavNavstevy().plan, 'počítá do deseti');
  assert.deepEqual(stavNavstevy().pripraveno, ['priprava']);
});

test('při obnovení načteme jméno pouze z ověřeného spojení, uzavřená návštěva se odpojí', async () => {
  const cas = '2026-03-05T13:45:00Z';
  sit((url) => url.endsWith('/pripojit') ? par() : Response.json({ ...navsteva, cas, max: null }));
  await pripojit();
  zastavit();
  await nacist();
  assert.equal(ziskat().navsteva?.jmeno, '');
  spustit();
  await krok();
  assert.equal(ziskat().navsteva?.jmeno, navsteva.jmeno);
  assert.equal(ziskat().navsteva?.cas, cas);
  assert.doesNotMatch(disk.get(klic)!, /Ema|2026-03-05/);
  const vazba = ziskat().vazba!;
  sdiletPripravu(vazba);
  posledni().prijmout({ typ: 'hotovo', text: 'Hotovo' });
  sdiletPripravu(vazba);
  assert.equal(ziskat().sdileni, false);
  posledni().prijmout({ typ: 'snapshot', stav: 'uzavreno' });
  await krok();
  assert.equal(ziskat().navsteva, null);
  assert.equal(klicenka.size, 0);
});

test('starší načítání nesmí přepsat novou událost, zneplatnění odstraní token i odběr', async () => {
  const pozde = zpozdeni();
  let prvni = true;
  sit((url) => {
    if (url.endsWith('/pripojit')) return par();
    if (prvni) { prvni = false; return stav(); }
    return pozde.ceka;
  });
  await pripojit();
  obnovitSpojeni();
  appState.currentState = 'background';
  posledni().prijmout({ typ: 'krok', krok: 'vpich' });
  pozde.vyresit(stav());
  await krok();
  assert.equal(stavNavstevy().krok, 'vpich');
  assert.equal(oznameni.length, 1);
  assert.doesNotMatch(JSON.stringify(oznameni), /Ema|vpich|Píchnutí/);
  posledni().close(4001);
  await krok();
  assert.equal(klicenka.size, 0);
  assert.equal(pozadi.size, 0);
  assert.equal(ziskat().navsteva, null);
  assert.equal(stavNavstevy().chyba, 'vyprselo');
});

test('původní token se bezpečně převede, stará fronta se neodešle bez potvrzení', async () => {
  disk.set(klic, JSON.stringify({ server, navsteva, hotovo: { odber: ['priprava'] }, fronta: { pripraveno: ['priprava'] } }));
  klicenka.set('hugo_rodic_token', 'puvodni');
  await nacist();
  spustit();
  await krok();
  assert.ok(ziskat().vazba);
  assert.equal(odeslane().length, 0);
  assert.match(posledni().url, /token=puvodni/);
  zastavit();
  zmenit(() => ({ server: 'https://druhe.test' }));
  const pocet = dotazy.length;
  spustit();
  await krok();
  assert.equal(dotazy.length, pocet);
  assert.equal(ziskat().navsteva, null);
});

test('ve vydané verzi nelze přepnout skutečnou návštěvu na ukázku', async (t) => {
  Object.assign(globalThis, { __DEV__: false });
  t.after(() => { Reflect.deleteProperty(globalThis, '__DEV__'); });
  await pripojit();
  zapnoutDemo();
  assert.equal(ziskat().demo, false);
  assert.equal(ziskat().navsteva?.jmeno, 'Ema');
  assert.equal(posledni().zavreny, false);
});

test('ukázka nesdílí předchozí přípravu a nepřidá skutečnou odměnu ani nemocniční kroky', async (t) => {
  Object.assign(globalThis, { __DEV__: true });
  t.after(() => { Reflect.deleteProperty(globalThis, '__DEV__'); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await pripojit();
  sdiletPripravu(ziskat().vazba!);
  zapnoutDemo();
  for (let i = 0; i < 18; i++) t.mock.timers.tick(3000);
  assert.equal(stavNavstevy().stav, 'hotovo');
  assert.equal(ziskat().sdileni, false);
  assert.equal(ziskat().fronta, null);
  assert.deepEqual(ziskat().nalepky, []);
  assert.deepEqual(ziskat().zNemocnice.odber, []);
  assert.equal(pozadi.size, 0);
  zastavit();
});
