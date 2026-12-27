import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { appState, disk, dotazy, klic, klicenka, krok, oznameni, pozadi, pristupKOznameni, secureStore, sit, TestSocket, uloziste, zpozdeni } from './nativni';
import { aktivovat, najit, neprectene, obnovit, odemknout, popisChyby, precteno, stavDomova, ulozitNastaveni, zamknout, zavritNalehave } from '../src/net/domov';
import { smazatTelefon } from '../src/net/soukromi';
import { pripojitKodem, sdiletPripravu, stavNavstevy, zrusitParovani } from '../src/net/zive';
import { dokoncitKrok, nacist, ziskat } from '../src/store/store';
import { denVraceni } from '../src/screens/rodic/domov/denVraceni';
import { terminNavstevy } from '../src/screens/rodic/termin';
import { cs } from '../src/i18n/cs';

const server = 'https://centrum.test';
const prihlaseni = (token = 'test-doma') => Response.json({ token, ucet: { id: '1', jmeno: 'Ada', dite: 'Ema' } });
const medvidek = {
  zapujcka: { od: '2026-01-01T10:00:00.123Z', do: '2026-01-15' }, nazev: 'Hugo doma',
  online: true, mluvi: false, baterie: 50, posledni_rozhovor: null,
};
const n = { hlasitost: 50, jas: 75, jazyk: 'cs', hlas: '', hlasy: [], online: true };
const polozka = {
  id: '11111111-1111-4111-8111-111111111111', typ: 'prosba', cas: '2026-01-02T18:00:00Z', nadpis: 'Prosba', text: 'Soukromá zpráva',
  nalehave: true, precteno: false,
};
const druha = { ...polozka, id: '22222222-2222-4222-8222-222222222222', nalehave: false };
const pozdejsi = { ...polozka, id: '33333333-3333-4333-8333-333333333333' };
const potvrzeni = () => dotazy.filter((d) => d.url.endsWith('/precteno')).map((d) => JSON.parse(String(d.init.body)));
function odpoved(url: string) {
  if (url.endsWith('/aktivovat') || url.endsWith('/prihlasit')) return prihlaseni();
  if (url.endsWith('/medvidek')) return Response.json(medvidek);
  if (url.endsWith('/upozorneni')) return Response.json([]);
  if (url.endsWith('/nastaveni')) return Response.json(n);
  if (url.endsWith('/najit')) return Response.json({ ok: true, online: true });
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

test('neúplný aktivační kód neodešle PIN ani nepřepne účet rodiny', async () => {
  await prihlasit();
  await krok();
  const pocet = dotazy.length;
  const spojeni = posledni();
  const pred = ziskat().hugoDoma;
  const ulozeno = klicenka.get('hugo_domov_token');
  assert.ok(pred && ulozeno);
  for (const kod of ['ABC234'.padEnd(21), 'Aß234', 'ABC23', 'ABC2345']) {
    await assert.rejects(aktivovat(server, kod, '123456'), /Zadejte šest znaků/);
  }
  assert.equal(dotazy.length, pocet);
  assert.equal(stavDomova().odemceno, true);
  assert.equal(ziskat().hugoDoma, pred);
  assert.equal(klicenka.get('hugo_domov_token'), ulozeno);
  assert.equal(posledni(), spojeni);
});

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

test('opožděné klepnutí z původní obrazovky neodešle příkaz novému medvídkovi', async () => {
  const dalsi = { ...medvidek, zapujcka: { od: '2026-03-01T08:30:00.000Z', do: '2026-03-15' } };
  let aktualni = medvidek;
  sit((url) => url.endsWith('/medvidek') ? Response.json(aktualni) : odpoved(url));
  await prihlasit();
  const od = stavDomova().medvidek!.zapujcka.od;
  aktualni = dalsi;
  posledni().prijmout({ typ: 'stav', medvidek: dalsi });
  await krok();
  const pocet = dotazy.length;
  await assert.rejects(ulozitNastaveni({ jas: 30 }, od), { status: 409 });
  await assert.rejects(najit(od), { status: 409 });
  assert.equal(dotazy.length, pocet);
  assert.equal(stavDomova().medvidek?.zapujcka.od, dalsi.zapujcka.od);
  assert.equal(stavDomova().nastaveni?.jas, n.jas);
  await najit(dalsi.zapujcka.od);
  assert.deepEqual(JSON.parse(String(dotazy.at(-1)?.init.body)), { od: dalsi.zapujcka.od });
});

test('dvojí stisk odešle každý příkaz jednou a potvrzení patří původním úpravám', async () => {
  const ulozeni = zpozdeni();
  const hledani = zpozdeni();
  sit((url, init) => {
    if (init.method === 'PUT') return ulozeni.ceka;
    if (url.endsWith('/najit')) return hledani.ceka;
    return odpoved(url);
  });
  await prihlasit();
  const od = stavDomova().medvidek!.zapujcka.od;
  const upravy = { jas: 40 };
  const ulozit = ulozitNastaveni(upravy, od);
  const najdi = najit(od);
  upravy.jas = 85;
  await assert.rejects(ulozitNastaveni(upravy, od), { status: -4 });
  await assert.rejects(najit(od), { status: -4 });
  assert.equal(dotazy.filter((d) => d.init.method === 'PUT').length, 1);
  assert.equal(dotazy.filter((d) => d.url.endsWith('/najit')).length, 1);
  ulozeni.vyresit(Response.json({ ...n, jas: 40 }));
  hledani.vyresit(Response.json({ ok: true, online: true }));
  assert.equal((await ulozit).jas, 40);
  assert.equal(upravy.jas, 85);
  assert.equal((await najdi).ok, true);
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

test('hledání vyžaduje dvě pravdivostní hodnoty a při výpadku se neopakuje', async () => {
  let vysledek: unknown;
  const pozde = zpozdeni();
  sit((url) => url.endsWith('/najit') ? vysledek === undefined ? pozde.ceka : Response.json(vysledek) : odpoved(url));
  await prihlasit();
  for (vysledek of [null, { ok: true }, { ok: 'true', online: true }, { ok: true, online: 1 }, { ok: true, online: false }]) {
    await assert.rejects(najit(), { status: -2 });
  }
  for (vysledek of [{ ok: false, online: false }, { ok: false, online: true }, { ok: true, online: true }]) {
    assert.deepEqual(await najit(), vysledek);
  }
  vysledek = undefined;
  const hledani = najit();
  posledni().close(1012);
  await obnovit();
  posledni().prijmout({ typ: 'stav', medvidek });
  pozde.vyresit(Response.json({ ok: true, online: true }));
  await assert.rejects(hledani, { status: 0 });
  assert.equal(dotazy.filter((d) => d.url.endsWith('/najit')).length, 9);
});

test('neplatná procenta, jazyk a hlasy se nedostanou do nastavení ani po uložení', async () => {
  const hlas = { id: 'TestovaciHlas12345', nazev: 'Adéla' };
  const platne = { ...n, hlas: hlas.id, hlasy: [hlas], jas: 0, hlasitost: 100, online: false };
  let vysledek: unknown = platne;
  sit((url) => url.endsWith('/nastaveni') ? Response.json(vysledek) : odpoved(url));
  await prihlasit();
  assert.deepEqual(stavDomova().nastaveni, platne);
  for (const zmena of [
    { jas: -1 }, { jas: 10.1 }, { hlasitost: 101 }, { hlasitost: null }, { online: 'ano' }, { jazyk: 'auto' },
    { hlas: 'jiny' }, { hlasy: [hlas, hlas] }, { hlasy: [{ ...hlas, nazev: ' ' }] }, { hlasy: [{ ...hlas, id: '' }] },
    { hlas: '', hlasy: [{ ...hlas, id: '<neplatný>' }] }, { hlasy: null },
  ]) {
    vysledek = { ...platne, ...zmena };
    await obnovit();
    assert.equal(stavDomova().nastaveni, null);
    assert.match(stavDomova().chyba!, /ověřit/);
  }
  vysledek = platne;
  await obnovit();
  await assert.rejects(ulozitNastaveni({ jas: 120 }), { status: -2 });
  for (const odpovedCentra of [{ ...platne, jas: 20, online: 0 }, { ...platne, jas: 25 }]) {
    vysledek = odpovedCentra;
    await assert.rejects(ulozitNastaveni({ jas: 20 }), { status: -2 });
    assert.equal(stavDomova().nastaveni, null);
    vysledek = platne;
    await obnovit();
  }
  assert.equal(dotazy.filter((d) => d.init.method === 'PUT').length, 2);
});

test('vadný stav z Centra nedovolí ovládání dřívějšího medvídka', async () => {
  let udaje: unknown = medvidek;
  sit((url) => url.endsWith('/medvidek') ? Response.json(udaje) : odpoved(url));
  await prihlasit();
  for (const zmena of [
    { nazev: ' ' }, { online: 1 }, { mluvi: 'ne' }, { baterie: 101 }, { baterie: -1 }, { baterie: 50.5 },
    { posledni_rozhovor: '2026-04-31T12:00:00Z' }, { posledni_rozhovor: 1 },
    { zapujcka: { ...medvidek.zapujcka, od: 'včera' } }, { zapujcka: { ...medvidek.zapujcka, do: '2026-02-29' } },
  ]) {
    udaje = { ...medvidek, ...zmena };
    await obnovit();
    assert.notEqual(stavDomova().spojeni, 'ano');
    assert.equal(stavDomova().medvidek, undefined);
    assert.equal(stavDomova().nastaveni, null);
    assert.equal(stavDomova().nacita, false);
    await assert.rejects(najit());
  }
  assert.equal(dotazy.some((d) => d.url.endsWith('/najit')), false);
  udaje = { ...medvidek, baterie: 0, posledni_rozhovor: '2026-01-02T18:00:00+01:00' };
  await obnovit();
  posledni().prijmout({ typ: 'stav', medvidek: udaje });
  assert.equal(stavDomova().medvidek?.baterie, 0);
  assert.equal(stavDomova().spojeni, 'ano');
});

test('vadný živý stav odstaví ovládání i při dobíhajícím načtení, naléhavá karta zůstane', async () => {
  const pozde = zpozdeni();
  let cekat = false;
  sit((url) => cekat && url.endsWith('/medvidek') ? pozde.ceka : odpoved(url));
  await prihlasit();
  const socket = posledni();
  socket.prijmout({ typ: 'upozorneni', polozka });
  cekat = true;
  const obnova = obnovit();
  socket.prijmout({ typ: 'stav', medvidek: { ...medvidek, baterie: '50' } });
  pozde.vyresit(Response.json(medvidek));
  await obnova;
  socket.prijmout({ typ: 'stav', medvidek });
  assert.equal(socket.zavreny, true);
  assert.equal(stavDomova().spojeni, 'obnovuji');
  assert.equal(stavDomova().nastaveni, null);
  assert.equal(stavDomova().nalehave?.id, polozka.id);
  await assert.rejects(najit());
  await assert.rejects(ulozitNastaveni({ jas: 30 }));
});

test('čas spojení prodlouží jen ověřený stav, platná zpráva a ping s časem po přihlášení', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  await aktivovat(server, 'ABC234', '123456');
  await krok();
  const prvni = posledni();
  t.mock.timers.tick(9000);
  prvni.prijmout({ typ: 'ping', ts: 123 });
  prvni.prijmout({ typ: 'upozorneni', polozka });
  t.mock.timers.tick(1000);
  assert.equal(prvni.zavreny, true);
  assert.equal(stavDomova().nalehave, null);
  await obnovit();
  const socket = posledni();
  socket.prijmout({ typ: 'stav', medvidek: { ...medvidek, baterie: null } });
  t.mock.timers.tick(49000);
  socket.prijmout({ typ: 'ping', ts: 123 });
  t.mock.timers.tick(49000);
  socket.prijmout({ typ: 'souhrn', polozka: { ...druha, typ: 'souhrn', strach: { pred: null, po: 0 } } });
  assert.deepEqual(stavDomova().schranka[0]?.strach, { pred: null, po: 0 });
  assert.equal(cs.domov.skoreStrachu(null), 'bez údaje');
  assert.equal(cs.domov.skoreStrachu(0), '0 z 5');
  t.mock.timers.tick(49000);
  assert.equal(socket.zavreny, false);
  for (const ts of [undefined, '123', -1, 0, 1.5]) socket.prijmout({ typ: 'ping', ts });
  socket.prijmout({ typ: 'nezname' });
  socket.prijmout({ typ: 'upozorneni', polozka: { ...polozka, cas: 'dnes' } });
  socket.prijmout({ typ: 'strach', polozka: { ...polozka, typ: 'strach', strach: { pred: 6, po: 2 } } });
  t.mock.timers.tick(1000);
  assert.equal(socket.zavreny, true);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(stavDomova().spojeni, 'obnovuji');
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
  assert.equal(stavDomova().nalehave?.id, polozka.id);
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
  assert.equal(stavDomova().nalehave?.id, polozka.id);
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
  puvodni.prijmout({ typ: 'upozorneni', polozka: druha });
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

test('uvolnění tlačítka na starší kartě ani návrat zpět nezavře nové naléhavé upozornění', async () => {
  await prihlasit();
  posledni().prijmout({ typ: 'upozorneni', polozka });
  const zobrazena = stavDomova().nalehave!;
  posledni().prijmout({ typ: 'upozorneni', polozka: pozdejsi });
  const nova = stavDomova().nalehave!;
  assert.equal(nova.id, pozdejsi.id);
  zavritNalehave(zobrazena);
  assert.equal(stavDomova().nalehave, nova);
  await precteno(nova.id);
  assert.equal(stavDomova().nalehave, nova);
  zavritNalehave(nova);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(neprectene(stavDomova()), 1);
});

test('zpráva i poslední rozhovor používají datum na oddělení a náhradní text bez času', () => {
  const cas = terminNavstevy('2026-12-31T23:15:00Z');
  assert.equal(cs.domov.casZpravy(cas), '1. 1. 2027 v 00:15 (čas v Česku)');
  assert.equal(cs.domov.posledni(cas), 'Poslední rozhovor 1. 1. 2027 v 00:15 (čas v Česku)');
  assert.match(cs.domov.casZpravy(null), /nelze zobrazit/);
  assert.match(cs.domov.posledni(null), /nelze zobrazit/);
});

test('nová zpráva má přednost před starší schránkou a přečtení se potvrdí až po úspěchu', async () => {
  const pozde = zpozdeni();
  let nacitam = false;
  let chyba = true;
  sit((url) => {
    if (url.endsWith('/upozorneni') && nacitam) return pozde.ceka;
    if (url.endsWith('/precteno') && chyba) return Response.json({}, { status: 503 });
    if (url.endsWith('/precteno')) return Response.json({ ok: true, zpravy: [polozka.id] });
    return odpoved(url);
  });
  await prihlasit();
  nacitam = true;
  const ceka = obnovit();
  posledni().prijmout({ typ: 'upozorneni', polozka });
  posledni().prijmout({ typ: 'upozorneni', polozka });
  pozde.vyresit(Response.json([]));
  await ceka;
  assert.equal(neprectene(stavDomova()), 1);
  await precteno(polozka.id);
  assert.equal(neprectene(stavDomova()), 1);
  assert.match(stavDomova().chyba!, /neuložilo/);
  chyba = false;
  await precteno();
  assert.deepEqual(potvrzeni(), [{ id: polozka.id }, { zpravy: [polozka.id] }]);
  assert.equal(neprectene(stavDomova()), 0);
  assert.equal(stavDomova().chyba, null);
});

test('potvrzení se týká jen zobrazených nepřečtených zpráv, ani po obnovení nezavře naléhavou kartu', async () => {
  const ceka = zpozdeni();
  const puvodni = [druha, polozka];
  let nova = false;
  sit((url) => {
    if (url.endsWith('/upozorneni')) return Response.json(nova ? [pozdejsi, ...puvodni] : puvodni);
    if (url.endsWith('/precteno') && !nova) return ceka.ceka;
    return odpoved(url);
  });
  await prihlasit();
  const vyber = stavDomova().schranka.map((p) => p.id);
  posledni().prijmout({ typ: 'upozorneni', polozka: pozdejsi });
  const zapis = precteno(undefined, vyber);
  vyber.reverse();
  await precteno();
  assert.equal(stavDomova().oznacuje, true);
  assert.equal(neprectene(stavDomova()), 3);
  assert.deepEqual(potvrzeni(), [{ zpravy: [druha.id, polozka.id] }]);
  nova = true;
  posledni().close(1012);
  await obnovit();
  posledni().prijmout({ typ: 'stav', medvidek });
  ceka.vyresit(Response.json({ ok: true, zpravy: [druha.id, polozka.id] }));
  await zapis;
  await obnovit();
  assert.equal(stavDomova().oznacuje, false);
  assert.deepEqual(stavDomova().schranka.filter((p) => !p.precteno).map((p) => p.id), [pozdejsi.id]);
  await precteno(pozdejsi.id);
  await precteno();
  assert.deepEqual(potvrzeni(), [{ zpravy: [druha.id, polozka.id] }, { id: pozdejsi.id }]);
  assert.equal(neprectene(stavDomova()), 0);
  assert.equal(stavDomova().nalehave?.id, pozdejsi.id);
});

test('prázdný, opakovaný nebo cizí výběr se neodešle a neúplné potvrzení nic nezmění', async () => {
  const zpravy = [druha.id, polozka.id];
  let vysledek: unknown;
  sit((url) => url.endsWith('/precteno') ? Response.json(vysledek) : odpoved(url));
  await prihlasit();
  posledni().prijmout({ typ: 'upozorneni', polozka });
  posledni().prijmout({ typ: 'upozorneni', polozka: druha });
  await precteno('');
  await precteno(polozka.id, zpravy);
  for (const vyber of [[], [polozka.id, polozka.id], [pozdejsi.id, polozka.id]]) await precteno(undefined, vyber);
  assert.deepEqual(potvrzeni(), []);
  for (vysledek of [
    null, { ok: true }, { ok: 1, zpravy }, { ok: false, zpravy }, { ok: true, zpravy: [druha.id] },
    { ok: true, zpravy: [...zpravy].reverse() }, { ok: true, zpravy: [...zpravy, pozdejsi.id] },
    { ok: true, zpravy: [druha.id, druha.id] }, { ok: true, zpravy: [druha.id, pozdejsi.id] },
  ]) {
    await precteno();
    assert.equal(neprectene(stavDomova()), 2);
    assert.equal(stavDomova().nalehave?.id, polozka.id);
    assert.match(stavDomova().chyba!, /neuložilo/);
  }
  for (vysledek of [{ ok: 'true' }, { ok: true, zpravy }]) {
    await precteno(polozka.id);
    assert.equal(neprectene(stavDomova()), 2);
  }
});

test('přerušené označení se neopakuje a pozdní potvrzení po zamknutí nemění novou schránku', async () => {
  const prvni = zpozdeni();
  const druhy = zpozdeni();
  const schranka = [polozka];
  sit((url) => {
    if (url.endsWith('/upozorneni')) return Response.json(schranka);
    if (url.endsWith('/precteno')) return potvrzeni().length === 1 ? prvni.ceka : druhy.ceka;
    return odpoved(url);
  });
  await prihlasit();
  const cekani = precteno();
  schranka.unshift(pozdejsi);
  posledni().prijmout({ typ: 'upozorneni', polozka: pozdejsi });
  prvni.odmitnout(new Error('private response'));
  await cekani;
  assert.equal(neprectene(stavDomova()), 2);
  assert.equal(stavDomova().nalehave?.id, pozdejsi.id);
  assert.doesNotMatch(stavDomova().chyba!, /private/);
  posledni().close(1012);
  await obnovit();
  assert.equal(neprectene(stavDomova()), 2);
  assert.equal(stavDomova().nalehave?.id, pozdejsi.id);
  assert.deepEqual(potvrzeni(), [{ zpravy: [polozka.id] }]);
  const dalsi = precteno(undefined, [polozka.id]);
  zamknout();
  await odemknout('123456');
  await krok();
  druhy.vyresit(Response.json({ ok: true, zpravy: [polozka.id] }));
  await dalsi;
  assert.equal(neprectene(stavDomova()), 2);
  assert.equal(stavDomova().nalehave, null);
  assert.equal(stavDomova().oznacuje, false);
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
