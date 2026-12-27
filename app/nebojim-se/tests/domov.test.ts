import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { appState, disk, dotazy, klic, klicenka, krok, oznameni, pozadi, pristupKOznameni, secureStore, sit, TestSocket, uloziste, zpozdeni } from './nativni';
import { aktivovat, najit, neprectene, obnovit, odemknout, popisChyby, precteno, stavDomova, ulozitNastaveni, zamknout } from '../src/net/domov';
import { smazatTelefon } from '../src/net/soukromi';
import { pripojitKodem, sdiletPripravu, stavNavstevy, zrusitParovani } from '../src/net/zive';
import { dokoncitKrok, nacist, ziskat } from '../src/store/store';
import { denVraceni } from '../src/screens/rodic/domov/denVraceni';

const server = 'https://centrum.test';
const prihlaseni = (token = 'test-doma') => Response.json({ token, ucet: { id: '1', jmeno: 'Ada', dite: 'Ema' } });
const medvidek = {
  zapujcka: { od: '2026-01-01T10:00:00.123Z', do: '2026-01-15' }, nazev: 'Hugo doma',
  online: true, mluvi: false, baterie: 50, posledni_rozhovor: null,
};
const n = { hlasitost: 50, jas: 75, jazyk: 'cs', hlas: '', hlasy: [], online: true };
const polozka = {
  id: '1', typ: 'prosba', cas: '2026-01-02T18:00:00Z', nadpis: 'Prosba', text: 'Soukromá zpráva',
  nalehave: true, precteno: false,
};
function odpoved(url: string) {
  if (url.endsWith('/aktivovat') || url.endsWith('/prihlasit')) return prihlaseni();
  if (url.endsWith('/medvidek')) return Response.json(medvidek);
  if (url.endsWith('/upozorneni')) return Response.json([]);
  if (url.endsWith('/nastaveni')) return Response.json(n);
  if (url.endsWith('/pripojit')) return Response.json({ token: 'test-navsteva', navsteva: { jmeno: 'Ema', vysetreni: 'odber' } });
  if (url.endsWith('/navsteva')) return Response.json({ stav: 'ceka', udalosti: [] });
  return Response.json({ ok: true });
}
const posledni = () => TestSocket.vsechny.at(-1)!;
const prihlasit = async () => {
  await aktivovat(server, 'ABC234', '123456');
  await krok();
  posledni().onopen?.();
  posledni().prijmout({ typ: 'stav', medvidek });
};

beforeEach(() => {
  appState.currentState = 'active';
  sit(odpoved);
});
afterEach(async () => { await smazatTelefon(); });

test('den vrácení určuje oddělení i přes půlnoc a na přestupný rok', () => {
  const z = medvidek.zapujcka;
  assert.equal(denVraceni(z), '15. 1. 2026');
  assert.equal(denVraceni({ ...z, do: '2027-01-01T00:00:00.000Z', den: '2026-12-31' }), '31. 12. 2026');
  assert.equal(denVraceni({ ...z, do: '2026-12-31T23:59:59-05:00', den: '2026-12-31' }), '31. 12. 2026');
  assert.equal(denVraceni({ ...z, den: '2028-02-29' }), '29. 2. 2028');
  assert.equal(denVraceni({ ...z, do: '2000-02-29' }), '29. 2. 2000');
});

test('neplatný den nepřepíšeme ani zdánlivě použitelným datem v poli do', () => {
  for (const den of [
    '', '0000-01-01', '2026-00-15', '2026-13-15', '2026-02-00', '2026-02-29', '2100-02-29', '2026-04-31',
    '2026-1-15', '15. 1. 2026', ' 2026-01-15', '2026-01-15T22:59:59.999Z', '2026-12-31T23:59:59+01:00', 'cizí údaj',
  ]) {
    assert.equal(denVraceni({ ...medvidek.zapujcka, den }), null, den);
    assert.equal(denVraceni({ ...medvidek.zapujcka, do: den }), null, den);
  }
});

test('novější den z živého spojení přežije opožděný snímek i zprávu po odpojení', async () => {
  const prvni = { ...medvidek, zapujcka: { ...medvidek.zapujcka, den: '2026-12-31' } };
  const dalsi = { ...medvidek, zapujcka: { ...medvidek.zapujcka, den: '2027-01-02' } };
  const pozde = zpozdeni();
  let cekat = false;
  sit((url) => {
    if (url.endsWith('/medvidek')) return cekat ? pozde.ceka : Response.json(prvni);
    return odpoved(url);
  });
  await aktivovat(server, 'ABC234', '123456');
  await krok();
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), '31. 12. 2026');
  const socket = posledni();
  socket.prijmout({ typ: 'stav', medvidek: prvni });
  cekat = true;
  const obnova = obnovit();
  socket.prijmout({ typ: 'stav', medvidek: dalsi });
  pozde.vyresit(Response.json(prvni));
  await obnova;
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), '2. 1. 2027');
  socket.close(1012);
  socket.prijmout({ typ: 'stav', medvidek: prvni });
  assert.equal(stavDomova().spojeni, 'obnovuji');
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), '2. 1. 2027');
  await assert.rejects(najit(), { status: 0 });
  assert.doesNotMatch(disk.get(klic)!, /2026-12-31|2027-01-02/);
});

test('nečitelný den neodpojí medvídka ani se nepřenese do příkazu', async () => {
  const vadny = { ...medvidek, zapujcka: { ...medvidek.zapujcka, den: ['2026-01-20'] } };
  sit((url) => url.endsWith('/medvidek') ? Response.json(vadny) : odpoved(url));
  await aktivovat(server, 'ABC234', '123456');
  await krok();
  assert.equal(typeof stavDomova().medvidek?.zapujcka.den, 'string');
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), null);
  const socket = posledni();
  socket.prijmout({ typ: 'stav', medvidek: { ...medvidek, zapujcka: { ...medvidek.zapujcka, den: null } } });
  assert.equal(stavDomova().spojeni, 'ano');
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), null);
  assert.equal(stavDomova().nastaveni?.jas, n.jas);
  await najit();
  assert.deepEqual(JSON.parse(String(dotazy.at(-1)?.init.body)), { od: medvidek.zapujcka.od });
  socket.prijmout({ typ: 'stav', medvidek });
  assert.equal(denVraceni(stavDomova().medvidek!.zapujcka), '15. 1. 2026');
  socket.close(4001);
  assert.equal(stavDomova().medvidek, undefined);
  assert.equal(stavDomova().odemceno, false);
});

test('PIN použije uložený token jen pro původní centrum, aktivace jiného centra ho nikdy neobdrží', async () => {
  await prihlasit();
  assert.equal(new Headers(dotazy[0].init.headers).has('authorization'), false);
  assert.equal(stavDomova().medvidek?.nazev, medvidek.nazev);
  const stary = posledni();
  zamknout();
  assert.equal(stary.zavreny, true);
  assert.equal(pozadi.size, 0);
  await odemknout('123456');
  await krok();
  const pin = dotazy.find((d) => d.url.endsWith('/prihlasit'))!;
  assert.equal(new Headers(pin.init.headers).get('authorization'), 'Bearer test-doma');
  assert.deepEqual(JSON.parse(String(pin.init.body)), { ucet: '1', pin: '123456' });
  assert.doesNotMatch(disk.get(klic)!, /123456|test-doma|Ema|Ada|Hugo doma/);
  const jiny = 'https://druhe.test';
  await aktivovat(jiny, 'ABC234', '123456');
  await krok();
  const novy = dotazy.find((d) => d.url === jiny + '/api/rodic/aktivovat')!;
  assert.equal(new Headers(novy.init.headers).has('authorization'), false);
  stary.close(4001);
  assert.equal(stavDomova().odemceno, true);
  assert.equal(pozadi.size, 1);
});

test('starší uložené zprávy a jména po načtení zmizí, postup a přihlášení zůstanou', async () => {
  disk.set(klic, JSON.stringify({
    domovCache: { schranka: [polozka], cas: polozka.cas }, hugoDoma: { ucet: '1', server, jmeno: 'Ada', dite: 'Ema' },
    hotovo: { odber: ['priprava'] },
  }));
  klicenka.set('hugo_domov_token', 'puvodni');
  await nacist();
  assert.doesNotMatch(disk.get(klic)!, /domovCache|Ema|Ada|Soukromá/);
  assert.equal(ziskat().hotovo.odber.length, 1);
  assert.equal(neprectene(stavDomova()), 0);
  await odemknout('123456');
  await krok();
  assert.equal(new Headers(dotazy[0].init.headers).get('authorization'), 'Bearer puvodni');
  assert.equal(stavDomova().odemceno, true);
});

test('hledání i společná změna hlasitosti a jasu patří k zobrazené zápůjčce', async () => {
  sit((url, init) => {
    if (url.endsWith('/najit')) return Response.json({ ok: true, online: true });
    if (init.method === 'PUT') return Response.json({ ...n, ...JSON.parse(String(init.body)) });
    return odpoved(url);
  });
  await prihlasit();
  assert.equal((await najit()).ok, true);
  assert.deepEqual(JSON.parse(String(dotazy.at(-1)?.init.body)), { od: medvidek.zapujcka.od });
  assert.equal(new Headers(dotazy.at(-1)?.init.headers).get('content-type'), 'application/json');
  await ulozitNastaveni({ hlasitost: 35, jas: 40 });
  assert.equal(dotazy.filter((d) => d.init.method === 'PUT').length, 1);
  assert.deepEqual(JSON.parse(String(dotazy.at(-1)?.init.body)), { hlasitost: 35, jas: 40, od: medvidek.zapujcka.od });
  assert.equal(stavDomova().nastaveni?.hlasitost, 35);
  assert.equal(stavDomova().nastaveni?.jas, 40);
});

test('odmítnutý příkaz obnoví novou zápůjčku stejné rodiny bez opakování změn', async () => {
  const dalsi = { ...medvidek, zapujcka: { od: '2026-03-01T08:30:00.000Z', do: '2026-03-15' } };
  let zmena = false;
  sit((url, init) => {
    if (init.method === 'PUT') {
      zmena = true;
      return Response.json({}, { status: 409 });
    }
    if (zmena && url.endsWith('/medvidek')) return Response.json(dalsi);
    return odpoved(url);
  });
  await prihlasit();
  await assert.rejects(ulozitNastaveni({ jas: 20 }), { status: 409 });
  await krok();
  assert.equal(stavDomova().medvidek?.zapujcka.od, dalsi.zapujcka.od);
  assert.equal(stavDomova().nastaveni?.jas, n.jas);
  assert.equal(dotazy.filter((d) => d.init.method === 'PUT').length, 1);
  await najit();
  assert.deepEqual(JSON.parse(String(dotazy.at(-1)?.init.body)), { od: dalsi.zapujcka.od });
});

test('konec zápůjčky mezi načtením stavu a nastavení skryje ovládání, účet zůstane', async () => {
  let skoncila = false;
  sit((url) => skoncila && url.endsWith('/nastaveni') ? Response.json({}, { status: 409 }) : odpoved(url));
  await prihlasit();
  skoncila = true;
  await obnovit();
  assert.equal(stavDomova().medvidek, null);
  assert.equal(stavDomova().nastaveni, null);
  assert.equal(stavDomova().chyba, null);
  assert.equal(stavDomova().odemceno, true);
  assert.equal(klicenka.size, 1);
});

test('výpadek pozastaví ovládání a pozdní odpovědi nesmí přepsat další zápůjčku', async () => {
  const ulozeni = zpozdeni();
  const hledani = zpozdeni();
  const nove = zpozdeni();
  let dalsi = false;
  const druhy = { ...medvidek, zapujcka: { od: '2026-02-01T08:00:00.000Z', do: '2026-02-15' } };
  sit((url, init) => {
    if (init.method === 'PUT') return ulozeni.ceka;
    if (url.endsWith('/najit')) return hledani.ceka;
    if (dalsi && url.endsWith('/medvidek')) return Response.json(druhy);
    if (dalsi && url.endsWith('/nastaveni')) return nove.ceka;
    return odpoved(url);
  });
  await prihlasit();
  const ulozit = ulozitNastaveni({ jas: 40 });
  const najdi = najit();
  posledni().close(1012);
  const pocet = dotazy.length;
  await assert.rejects(najit(), { status: 0 });
  await assert.rejects(ulozitNastaveni({ jas: 30 }), { status: 0 });
  assert.equal(dotazy.length, pocet);
  dalsi = true;
  const obnoveni = obnovit();
  await krok();
  assert.equal(stavDomova().nastaveni, null);
  nove.vyresit(Response.json({ ...n, jas: 80 }));
  await obnoveni;
  posledni().onopen?.();
  posledni().prijmout({ typ: 'ping' });
  assert.equal(stavDomova().spojeni, 'obnovuji');
  await assert.rejects(najit(), { status: 0 });
  posledni().prijmout({ typ: 'stav', medvidek: druhy });
  assert.equal(stavDomova().spojeni, 'ano');
  ulozeni.vyresit(Response.json({ ...n, jas: 40 }));
  await assert.rejects(ulozit);
  hledani.vyresit(Response.json({}, { status: 409 }));
  await assert.rejects(najdi, { status: 409 });
  assert.equal(stavDomova().medvidek?.zapujcka.od, druhy.zapujcka.od);
  assert.equal(stavDomova().nastaveni?.jas, 80);
});

test('po vrácení dorazí do schránky i potvrzení a zmizí nastavení', async () => {
  let vraceno = false;
  sit((url) => {
    if (vraceno && url.endsWith('/medvidek')) return Response.json({ zapujcka: null });
    if (vraceno && url.endsWith('/upozorneni')) return Response.json([{ ...polozka, typ: 'zapujcka', nalehave: false }]);
    return odpoved(url);
  });
  await prihlasit();
  vraceno = true;
  posledni().prijmout({ typ: 'stav', medvidek: null });
  assert.equal(stavDomova().nastaveni, null);
  await krok();
  assert.equal(stavDomova().schranka[0]?.typ, 'zapujcka');
});

test('bez podpory Hugo domů není blokovaná návštěva ani příprava a cizí chybový text se nezobrazí', async () => {
  sit((url) => url.endsWith('/aktivovat') ? Response.json({ chyba: 'Unknown path' }, { status: 404 }) : odpoved(url));
  await assert.rejects(aktivovat(server, 'ABC234', '123456'), (e: unknown) => {
    assert.match(popisChyby(e), /Hugo domů zde není dostupný/);
    assert.doesNotMatch(popisChyby(e), /Unknown/);
    return true;
  });
  assert.equal(stavDomova().odemceno, false);
  await pripojitKodem(server, 'ABC234');
  await krok();
  dokoncitKrok('odber', 'priprava');
  assert.equal(ziskat().navsteva?.vysetreni, 'odber');
  assert.equal(ziskat().hotovo.odber.length, 1);
});

test('opětovný PIN po odpovědi 401 obnoví spojení, staré události neotevřou rodičovskou kartu', async () => {
  let vyprselo = false;
  sit((url) => vyprselo && url.endsWith('/medvidek') ? Response.json({}, { status: 401 }) : odpoved(url));
  await prihlasit();
  const prvni = posledni();
  prvni.prijmout({ typ: 'upozorneni', polozka });
  assert.equal(stavDomova().nalehave?.id, '1');
  assert.equal(oznameni.length, 0);
  vyprselo = true;
  await obnovit();
  assert.equal(stavDomova().odemceno, false);
  assert.equal(stavDomova().nalehave, null);
  assert.deepEqual(stavDomova().schranka, []);
  assert.equal(pozadi.size, 0);
  vyprselo = false;
  await odemknout('123456');
  await krok();
  prvni.prijmout({ typ: 'upozorneni', polozka });
  assert.equal(stavDomova().nalehave, null);
  assert.notEqual(posledni(), prvni);
  posledni().close(4001);
  assert.equal(stavDomova().odemceno, false);
});

test('přepnutí do pozadí zavře soukromou schránku i při pozdním načtení, postup a účet zůstanou', async () => {
  const pozde = zpozdeni();
  let cekat = false;
  sit((url) => cekat && url.endsWith('/upozorneni') ? pozde.ceka : odpoved(url));
  dokoncitKrok('odber', 'priprava');
  await prihlasit();
  const puvodni = posledni();
  puvodni.prijmout({ typ: 'upozorneni', polozka });
  assert.equal(stavDomova().nalehave?.id, '1');
  cekat = true;
  const nacitani = obnovit();
  appState.zmenit('background');
  assert.equal(puvodni.zavreny, true);
  assert.equal(pozadi.size, 0);
  assert.equal(stavDomova().odemceno, false);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(stavDomova().medvidek, undefined);
  assert.equal(stavDomova().nastaveni, null);
  assert.deepEqual(stavDomova().schranka, []);
  const pocet = dotazy.length;
  appState.zmenit('active');
  puvodni.prijmout({ typ: 'upozorneni', polozka: { ...polozka, id: '2' } });
  pozde.vyresit(Response.json([polozka]));
  await nacitani;
  assert.equal(dotazy.length, pocet);
  assert.equal(stavDomova().odemceno, false);
  assert.deepEqual(stavDomova().schranka, []);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(oznameni.length, 0);
  assert.deepEqual(ziskat().hotovo.odber, ['priprava']);
  assert.equal(ziskat().hugoDoma?.ucet, '1');
  assert.equal(klicenka.size, 1);
  cekat = false;
  await odemknout('123456');
  await krok();
  assert.equal(stavDomova().odemceno, true);
  assert.notEqual(posledni(), puvodni);
});

test('opožděné ověření PINu po návratu z pozadí schránku neodemkne', async () => {
  const pozde = zpozdeni();
  sit((url) => url.endsWith('/prihlasit') ? pozde.ceka : odpoved(url));
  await prihlasit();
  zamknout();
  const pokus = odemknout('123456');
  await krok();
  assert.match(dotazy.at(-1)!.url, /prihlasit$/);
  appState.zmenit('background');
  appState.zmenit('active');
  pozde.vyresit(prihlaseni('pozdni'));
  await pokus;
  await krok();
  assert.equal(stavDomova().odemceno, false);
  assert.equal(pozadi.size, 0);
  assert.doesNotMatch(klicenka.get('hugo_domov_token')!, /pozdni/);
});

test('Hugo domů nežádá oznámení, systémový dialog návštěvy neobnoví odemčenou schránku', async (t) => {
  t.mock.method(pristupKOznameni, 'getPermissionsAsync', async () => ({ granted: false, canAskAgain: true }));
  const zadost = t.mock.method(pristupKOznameni, 'requestPermissionsAsync', async () => {
    appState.zmenit('background');
    appState.zmenit('active');
  });
  await prihlasit();
  assert.equal(zadost.mock.callCount(), 0);
  await pripojitKodem(server, 'ABC234');
  await krok();
  assert.equal(zadost.mock.callCount(), 1);
  assert.equal(stavDomova().odemceno, false);
  assert.equal(ziskat().navsteva?.jmeno, 'Ema');
  assert.equal(ziskat().hugoDoma?.ucet, '1');
  assert.equal(pozadi.size, 1);
});

test('nová zpráva má přednost před starší schránkou a přečtení se potvrdí až po úspěchu', async () => {
  const pozde = zpozdeni();
  let nacitam = false;
  let chyba = true;
  sit((url) => {
    if (url.endsWith('/upozorneni') && nacitam) return pozde.ceka;
    if (url.endsWith('/precteno') && chyba) return Response.json({}, { status: 503 });
    return odpoved(url);
  });
  await prihlasit();
  nacitam = true;
  const ceka = obnovit();
  posledni().prijmout({ typ: 'strach', polozka });
  posledni().prijmout({ typ: 'strach', polozka });
  pozde.vyresit(Response.json([]));
  await ceka;
  assert.equal(neprectene(stavDomova()), 1);
  await precteno('1');
  assert.equal(neprectene(stavDomova()), 1);
  assert.match(stavDomova().chyba!, /neuložilo/);
  chyba = false;
  await precteno();
  assert.equal(neprectene(stavDomova()), 0);
  assert.equal(stavDomova().chyba, null);
});

test('Smazat vše zruší oba odběry, obě pověření, oznámení, rozpracované přenosy i poslední zprávu', async () => {
  const pozde = zpozdeni();
  sit((url, init) => init.method === 'PUT' || url.endsWith('/priprava') ? pozde.ceka : odpoved(url));
  await prihlasit();
  const domov = posledni();
  domov.prijmout({ typ: 'upozorneni', polozka });
  oznameni.push({ title: 'HUGO pro rodiče' });
  await pripojitKodem(server, 'ABC234');
  await krok();
  const navsteva = posledni();
  dokoncitKrok('odber', 'priprava');
  sdiletPripravu(ziskat().vazba!);
  assert.equal(klicenka.size, 2);
  assert.equal(pozadi.size, 2);
  assert.ok(ziskat().fronta);
  const nastaveni = ulozitNastaveni({ jas: 80 });
  assert.equal(await smazatTelefon(), true);
  domov.prijmout({ typ: 'upozorneni', polozka });
  navsteva.prijmout({ typ: 'hotovo', text: 'Pozdě' });
  pozde.vyresit(Response.json({ ...n, jas: 80 }));
  await assert.rejects(nastaveni);
  await krok();
  assert.equal(pozadi.size, 0);
  assert.equal(klicenka.size, 0);
  assert.equal(disk.size, 0);
  assert.equal(oznameni.length, 0);
  assert.equal(ziskat().fronta, null);
  assert.equal(ziskat().hugoDoma, null);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(stavDomova().nastaveni, null);
  assert.equal(stavNavstevy().hotovo, null);
  assert.equal(navsteva.zavreny && domov.zavreny, true);
});

test('opožděné přihlášení ani připojení k návštěvě neobnoví smazaná data', async () => {
  const prvni = zpozdeni();
  const druhe = zpozdeni();
  sit((url) => url.endsWith('/aktivovat') ? prvni.ceka : druhe.ceka);
  const a = aktivovat(server, 'ABC234', '123456');
  const b = pripojitKodem(server, 'ABC234');
  assert.equal(await smazatTelefon(), true);
  prvni.vyresit(prihlaseni());
  druhe.vyresit(odpoved('/pripojit'));
  await Promise.all([a, b]);
  assert.equal(stavDomova().odemceno, false);
  assert.equal(ziskat().navsteva, null);
  assert.equal(klicenka.size + disk.size + pozadi.size, 0);
});

test('selhání mazání klíčenky nebo disku nezamlčí a dovolí bezpečné opakování', async (t) => {
  await prihlasit();
  t.mock.method(secureStore, 'deleteItemAsync', async () => { throw new Error('test'); }, { times: 2 });
  t.mock.method(uloziste, 'removeItem', async () => { throw new Error('test'); }, { times: 1 });
  assert.equal(await smazatTelefon(), false);
  assert.equal(stavDomova().odemceno, false);
  assert.equal(pozadi.size, 0);
  assert.equal(await smazatTelefon(), true);
  assert.equal(klicenka.size + disk.size, 0);
});

test('odchod k dítěti během zápisu do klíčenky nezanechá nový přístup ani rodičovský odběr', async (t) => {
  let pokracovat!: () => void;
  const ceka = new Promise<void>((resolve) => { pokracovat = resolve; });
  let zapisuje = 0;
  t.mock.method(secureStore, 'setItemAsync', async (k: string, v: string) => {
    zapisuje++;
    await ceka;
    klicenka.set(k, v);
  });
  const domov = aktivovat(server, 'ABC234', '123456');
  const navsteva = pripojitKodem(server, 'DEF567');
  await krok();
  assert.equal(zapisuje, 2);
  zamknout();
  zrusitParovani();
  pokracovat();
  await Promise.all([domov, navsteva]);
  assert.equal(klicenka.size + pozadi.size, 0);
  assert.equal(ziskat().hugoDoma, null);
  assert.equal(ziskat().navsteva, null);
});
