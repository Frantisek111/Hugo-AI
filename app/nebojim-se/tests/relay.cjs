/** Dvě rodiny, skutečný relay, HTTP a WebSockety. Všechny sokety jsou jen na 127.0.0.1. */
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { once } = require('node:events');
const { test } = require('node:test');
const Ws = require('ws');
const telefon = require('./nativni.ts');
const { adresa, centrum, overit, sestava } = require('./rodiny.cjs');
const { jeCestaDomov } = centrum('./src/server/domov/index.ts');
const { spustitRelayKlient } = centrum('./src/server/rodic/relay-klient.ts');
const { denZ } = centrum('./src/server/events/soubory.ts');
const { PIN_POKUSU, PIN_ZAMEK_MIN } = centrum('./src/shared/domov.ts');
const postup = require('../src/store/store.ts');
const navsteva = require('../src/net/zive.ts');
const doma = require('../src/net/domov.ts');
const { adresaCentra, wsAdresa, zavolat } = require('../src/net/api.ts');

async function propojit(t, { rodice, zapujcky }) {
  const { vytvorRelay } = await import('../../relay/relay.mjs');
  const token = randomUUID();
  const server = vytvorRelay({ token });
  const spojeni = new Set();
  server.on('connection', (s) => {
    spojeni.add(s);
    s.once('close', () => spojeni.delete(s));
  });
  let tunel;
  server.on('upgrade', (req, socket) => {
    if (req.url === '/tunel') tunel = socket;
  });
  const puvodni = { fetch, WebSocket };
  let zastavit;
  t.after(async () => {
    zastavit?.();
    Object.assign(globalThis, puvodni);
    const zavreno = once(server, 'close');
    server.close();
    for (const s of spojeni) s.destroy();
    await zavreno;
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const host = '127.0.0.1:' + server.address().port;
  assert.equal(adresaCentra('http://' + host, false), null);
  // Aplikace sestaví i ověří HTTPS a WSS. Pouze tento test nahradí cílový socket.
  globalThis.fetch = (url, init) => {
    const cil = new URL(url);
    assert.equal(cil.origin, adresa);
    assert.ok(cil.pathname.startsWith('/api/rodic/'));
    return puvodni.fetch('http://' + host + cil.pathname + cil.search, { ...init, redirect: 'error' });
  };
  const konce = [];
  globalThis.WebSocket = class extends Ws {
    constructor(url) {
      const cil = new URL(url);
      assert.equal(cil.origin + cil.pathname, 'wss://rodice.test/ws/rodic');
      super('ws://' + host + cil.pathname + cil.search);
      this.on('close', (kod) => konce.push(kod));
    }
  };

  // Stejná volba obsluh jako v events/start.ts. Klient načítá nastavení při startu.
  const env = process.env;
  try {
    process.env = { RELAY_URL: 'ws://' + host + '/tunel', RELAY_TOKEN: token };
    zastavit = spustitRelayKlient({
      http: (r) => jeCestaDomov(r.metoda, r.cesta) ? zapujcky.http(r) : rodice.handler.http(r),
      wsOtevrit: (_id, klic, ip, posli, zavri) => ({
        ...(zapujcky.wsOtevrit(klic, posli, zavri) ?? rodice.handler.wsOtevrit(klic, ip, posli, zavri)),
        zprava: () => {},
      }),
    });
  } finally {
    process.env = env;
  }
  await overit(() => tunel, 'Centrum se nepřipojilo k relay');
  return { prerusit: () => tunel.destroy(), konce };
}

const pozadavek = (token, cesta, telo, method = telo ? 'POST' : 'GET') =>
  zavolat(adresa, '/api/rodic/' + cesta, { token, method, body: JSON.stringify(telo) });

function sledovat(token) {
  const ws = new WebSocket(wsAdresa(adresa, token));
  const zpravy = [];
  ws.on('message', (z) => zpravy.push(JSON.parse(z.toString())));
  return { zpravy, konec: once(ws, 'close') };
}

test('Relay obnoví návštěvu i domácí účet a oddělí obě rodiny při předání Huga', { timeout: 30_000 }, async (t) => {
  const tym = sestava(t);
  const { hodiny, rodice, kniha, zapujcky: { sluzba } } = tym;
  const { prerusit, konce } = await propojit(t, tym);
  const { ucty } = sluzba;
  const rodina = (jmeno, cas) => {
    const v = kniha.naplanovat({ jmeno, vek: '6', vysetreni: 'odber', oddeleni: 'Odběry', cas });
    const u = ucty.vytvorit({ jmeno: 'Test', dite: jmeno, oddeleni: 'Odběry' });
    return { v, u, pozvanka: rodice.sluzba.pozvat(v.id).qr, aktivace: ucty.aktivace(u.id).qr };
  };
  const a = rodina('Ema', '2026-10-25T00:30:00.000Z');
  const b = rodina('Vojta', '2026-10-25T01:30:00.000Z');
  const pin = '123024';
  const stav = doma.stavDomova;
  const zive = navsteva.stavNavstevy;
  await navsteva.pripojitKodem(adresa, a.pozvanka.kod);
  await doma.aktivovat(adresa, a.aktivace.kod, pin);
  await overit(() => zive().spojeni === 'ano' && stav().spojeni === 'ano', 'První telefon');
  const pristup = (klic) => JSON.parse(telefon.klicenka.get(klic)).token;
  const navstevaA = pristup('hugo_rodic_token');
  const domaA = pristup('hugo_domov_token');
  const { token: navstevaB } = await pozadavek(null, 'pripojit', { kod: b.pozvanka.kod });
  const { token: domaB } = await pozadavek(null, 'aktivovat', { kod: b.aktivace.kod, pin: '556699' });
  await assert.rejects(pozadavek(domaA, 'navsteva'), { status: 401 });
  await assert.rejects(pozadavek(domaA, 'priprava', { plan: 'Můj plán' }), { status: 401 });
  await assert.rejects(pozadavek(navstevaA, 'medvidek'), { status: 401 });
  await assert.rejects(pozadavek(domaA, 'prihlasit', { ucet: b.u.id, pin: '556699' }), { status: 401 });

  const pujceno = await sluzba.pujcit('hugo-01', a.u.id, denZ(hodiny.ted));
  await overit(() => stav().nastaveni, 'První zápůjčka');
  await assert.rejects(pozadavek(navstevaA, 'medvidek/nastaveni', { od: pujceno.od, jas: 20 }, 'PUT'), { status: 401 });
  await doma.ulozitNastaveni({ jas: 35, jazyk: 'sk' });
  assert.equal((await pozadavek(domaA, 'medvidek/nastaveni')).jas, 35);
  assert.deepEqual(await pozadavek(domaB, 'medvidek'), { zapujcka: null });
  assert.ok((await doma.najit()).ok);

  // Skutečné přerušení tunelu. Centrum i telefon musí spojení navázat samy.
  prerusit();
  await overit(() => zive().spojeni === 'obnovuji' && stav().spojeni === 'obnovuji', 'Výpadek');
  assert.deepEqual(konce, [1012, 1012]);
  postup.dokoncitKrok('odber', 'priprava');
  navsteva.sdiletPripravu(postup.ziskat().vazba);
  assert.ok(postup.ziskat().fronta);
  sluzba.zprava('hugo-01', { typ: 'upozorneni', id: 'a', uroven: 'nalehave', prosba: true }, hodiny.ted);
  await overit(() => zive().spojeni === 'ano' && stav().spojeni === 'ano' && !postup.ziskat().fronta
    && stav().schranka.some((p) => p.nalehave), 'Opětovné připojení a obnova dat');
  assert.equal(postup.ziskat().navsteva.cas, a.v.planovano);
  assert.equal((await pozadavek(navstevaB, 'navsteva')).cas, b.v.planovano);
  assert.equal(stav().medvidek.zapujcka.den, pujceno.den);
  assert.equal((await pozadavek(domaA, 'medvidek')).zapujcka.den, pujceno.den);
  assert.deepEqual(kniha.podleId(a.v.id).priprava.map((p) => p.krok), ['priprava']);
  assert.deepEqual(kniha.podleId(b.v.id).priprava, []);
  const druha = sledovat(navstevaB);
  const druhyDomov = sledovat(domaB);
  await overit(() => druha.zpravy[0]?.typ === 'snapshot' && druhyDomov.zpravy[0]?.typ === 'stav', 'Druhý telefon');
  assert.equal(druhyDomov.zpravy[0].medvidek, null);
  const medvidek = {
    zarizeni: 'hugo-02', nazev_zarizeni: 'Fanda', oddeleni: 'Odběry', umisteni: 'pokoj 1', vysetreni: 'odber', jazyk: 'cs',
  };
  kniha.vydat({ ...medvidek, dite_jmeno: 'Ema', dite_vek: '6' }, a.v.id);
  kniha.faze(medvidek, 'gumicka', hodiny.ted);
  rodice.sluzba.soulad();
  await overit(() => zive().krok === 'gumicka', 'Živý krok po výpadku');
  await pozadavek(navstevaB, 'priprava', { plan: 'Plán druhé rodiny' });
  await overit(() => druha.zpravy.some((z) => z.typ === 'plan'), 'Druhý plán');
  assert.ok(!druha.zpravy.some((z) => z.typ === 'krok'));
  assert.equal(zive().plan, null);
  kniha.faze(medvidek, 'hotovo', hodiny.ted + 1000);
  rodice.sluzba.soulad();
  await overit(() => zive().stav === 'hotovo', 'Konec vyšetření');
  rodice.sluzba.zneplatnit(a.v.id);
  await overit(() => !postup.ziskat().navsteva, 'Konec přístupu k návštěvě');
  await assert.rejects(pozadavek(navstevaA, 'navsteva'), { status: 401 });
  const puvodniNavsteva = sledovat(navstevaA);
  assert.equal((await puvodniNavsteva.konec)[0], 4001);
  assert.deepEqual(puvodniNavsteva.zpravy, []);
  assert.equal((await pozadavek(navstevaB, 'navsteva')).plan.text, 'Plán druhé rodiny');
  assert.equal(stav().odemceno, true);

  telefon.appState.zmenit('background');
  assert.equal(stav().odemceno, false);
  assert.deepEqual(stav().schranka, []);
  telefon.appState.zmenit('active');
  for (let i = 1; i <= PIN_POKUSU; i++) {
    await assert.rejects(doma.odemknout('000000'), { status: i === PIN_POKUSU ? 429 : 401 });
  }
  await assert.rejects(doma.odemknout(pin), { status: 429 });
  assert.equal(stav().odemceno, false);
  assert.equal((await pozadavek(domaB, 'ja')).id, b.u.id);
  hodiny.ted += PIN_ZAMEK_MIN * 60_000;
  await doma.odemknout(pin);
  await overit(() => stav().spojeni === 'ano' && stav().nastaveni?.jazyk === 'sk', 'Po zámku PINu');
  await doma.precteno();
  assert.equal(doma.neprectene(stav()), 0);

  // Mezi uplynutím data zápůjčky a dalším stavem přes WS se rodič pokusí Huga najít.
  hodiny.ted = Date.parse(pujceno.do);
  await assert.rejects(doma.najit(), { status: 409 });
  assert.equal(stav().medvidek, null);
  assert.equal(stav().nastaveni, null);
  assert.equal(stav().odemceno, true);
  assert.equal(sluzba.rezervovano('hugo-01'), true);
  await sluzba.ukoncit('hugo-01', pujceno);
  await doma.obnovit();
  assert.equal(stav().schranka[0]?.nadpis, 'Zápůjčka skončila');
  hodiny.ted += 1000;
  const nove = await sluzba.pujcit('hugo-01', b.u.id, denZ(hodiny.ted));
  await overit(() => druhyDomov.zpravy.some((z) => z.medvidek?.zapujcka.od === nove.od), 'Druhá zápůjčka');
  assert.equal((await pozadavek(domaB, 'medvidek/nastaveni')).jazyk, 'cs');
  await assert.rejects(pozadavek(domaA, 'medvidek/nastaveni', { od: pujceno.od, jas: 5 }, 'PUT'), { status: 409 });
  assert.deepEqual(await pozadavek(domaA, 'medvidek'), { zapujcka: null });
  sluzba.zprava('hugo-01', { typ: 'upozorneni', id: 'b', uroven: 'nalehave', prosba: true }, hodiny.ted);
  await overit(() => druhyDomov.zpravy.some((z) => z.polozka?.nalehave), 'Zpráva druhé rodiny');
  const zpravyB = await pozadavek(domaB, 'upozorneni');
  assert.ok(druhyDomov.zpravy.every((z) => !z.medvidek || z.medvidek.zapujcka.od === nove.od));
  assert.equal(zpravyB.filter((p) => p.nalehave).length, 1);
  assert.ok(!zpravyB.some((p) => stav().schranka.some((z) => z.id === p.id)));
  // Smíšený výběr nesmí na serveru přečíst ani platnou část. Nepotvrzenou žádost neopakujeme.
  const vlastni = stav().schranka.find((p) => !p.precteno);
  const cizi = zpravyB.find((p) => p.nalehave);
  assert.ok(vlastni && cizi);
  const potvrdit = (zpravy) => pozadavek(domaA, 'upozorneni/precteno', { zpravy });
  await assert.rejects(potvrdit([vlastni.id, cizi.id]), { status: 409 });
  await assert.rejects(pozadavek(domaA, 'upozorneni/precteno', {}), { status: 400 });
  await doma.obnovit();
  assert.equal(stav().schranka.find((p) => p.id === vlastni.id)?.precteno, false);
  assert.deepEqual(await potvrdit([vlastni.id]), { ok: true, zpravy: [vlastni.id] });
  await doma.obnovit();
  assert.equal(stav().schranka.find((p) => p.id === vlastni.id)?.precteno, true);
  assert.deepEqual(await pozadavek(domaB, 'upozorneni'), zpravyB);
  assert.equal(stav().nalehave, null);
  ucty.aktivace(a.u.id);
  await overit(() => !stav().odemceno, 'Nová aktivace odpojila původní telefon');
  assert.deepEqual(stav().schranka, []);
  await assert.rejects(pozadavek(domaA, 'ja'), { status: 401 });
  const stary = sledovat(domaA);
  assert.equal((await stary.konec)[0], 4001);
  assert.deepEqual(stary.zpravy, []);
  await sluzba.ukoncit('hugo-01', nove);
  await overit(() => druhyDomov.zpravy.at(-1)?.medvidek === null, 'Vrácení druhou rodinou');

  // Stejný účet i medvídek, ale jiná zápůjčka. Opožděné příkazy z původní musí selhat.
  hodiny.ted += 1000;
  const dalsi = await sluzba.pujcit('hugo-01', b.u.id, denZ(hodiny.ted));
  await overit(() => druhyDomov.zpravy.some((z) => z.medvidek?.zapujcka.od === dalsi.od), 'Nová zápůjčka stejné rodiny');
  await assert.rejects(pozadavek(domaB, 'medvidek/najit', { od: nove.od }), { status: 409 });
  await assert.rejects(pozadavek(domaB, 'medvidek/nastaveni', { od: nove.od, jazyk: 'sk' }, 'PUT'), { status: 409 });
  assert.equal((await pozadavek(domaB, 'medvidek/nastaveni')).jazyk, 'cs');
  assert.ok((await pozadavek(domaB, 'medvidek/najit', { od: dalsi.od })).ok);
  assert.equal((await pozadavek(domaB, 'medvidek/nastaveni', { od: dalsi.od, jazyk: 'sk' }, 'PUT')).jazyk, 'sk');
  await sluzba.ukoncit('hugo-01', dalsi);
  ucty.odhlasit(b.u.id);
  assert.equal((await druhyDomov.konec)[0], 4001);
  rodice.sluzba.zneplatnit(b.v.id);
  assert.equal((await druha.konec)[0], 4001);
});
