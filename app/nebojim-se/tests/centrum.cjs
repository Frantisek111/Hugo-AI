/** Volitelná kontrola rodinné aplikace s místním Centrem. Nepoužívá síť ani data nemocnice. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createRequire } = require('node:module');
const path = require('node:path');
const { test } = require('node:test');
const { setTimeout: pockat } = require('node:timers/promises');
const telefon = require('./nativni.ts');
const postup = require('../src/store/store.ts');
const navsteva = require('../src/net/zive.ts');
const doma = require('../src/net/domov.ts');
const { precistQr } = require('../src/net/api.ts');
const { smazatTelefon } = require('../src/net/soukromi.ts');

// Centrum má vlastní závislosti a vlastní konfiguraci TypeScriptu.
const centrum = createRequire(require.resolve('../../package.json'));
const Fastify = centrum('fastify');
const { testovaciFaze2 } = centrum('./src/server/events/testovaci-jadro.ts');
const { vytvoritDomov } = centrum('./src/server/domov/index.ts');
const { vytvoritRodice } = centrum('./src/server/rodic/index.ts');
const { KnihaNavstev } = centrum('./src/server/vysetreni/kniha.ts');
const adresa = 'https://rodice.test';

async function overit(podminka, popis) {
  for (let i = 0; i < 300; i++) {
    if (podminka()) return;
    await pockat(10);
  }
  assert.fail(popis);
}

function propojit(brana, rodice, zapujcky) {
  telefon.sit(async (url, init) => {
    const cil = new URL(url);
    assert.equal(cil.origin, adresa);
    const r = await brana.inject({
      method: init.method || 'GET', url: cil.pathname, headers: init.headers, payload: init.body,
    });
    return new Response(r.body, { status: r.statusCode });
  });
  // Místo portu předáme zprávy přímo stejným obsluhám jako brána Centra.
  globalThis.WebSocket = class MistniSocket extends telefon.TestSocket {
    constructor(url) {
      super(url);
      const cil = new URL(url);
      assert.equal(cil.origin + cil.pathname, 'wss://rodice.test/ws/rodic');
      const token = cil.searchParams.get('token');
      setImmediate(() => {
        if (this.zavreny) return;
        this.onopen();
        const poslat = (data) => this.prijmout(data);
        const odebrat = () => this.close(4001);
        this.odber = zapujcky.wsOtevrit(token, poslat, odebrat)
          ?? rodice.handler.wsOtevrit(token, '127.0.0.1', poslat, odebrat);
        if (this.zavreny) this.odber.zavrit();
      });
    }
    close(kod) {
      if (this.zavreny) return;
      this.odber?.zavrit();
      super.close(kod);
    }
  };
}

test('Centrum a Nebojím se sdílejí přípravu jen do dokončení a oddělují zápůjčku', async (t) => {
  const brana = Fastify();
  const { dir, hodiny, jadro } = testovaciFaze2();
  jadro.upravZarizeni('hugo-01', { CHILD_NAME: '', CHILD_AGE: '' });
  const zaklad = { dataDir: dir, now: () => hodiny.ted, verejnaUrl: () => adresa };
  const kniha = new KnihaNavstev(path.join(dir, 'navstevy.jsonl'), zaklad.now);
  const rodice = vytvoritRodice({
    ...zaklad, kniha, upozorneni: () => [], spojeni: () => undefined, posliConfig: () => true,
  });
  const zapujcky = vytvoritDomov({
    ...zaklad, cost: 4, getDevice: jadro.getDevice, spojeni: () => ({ pripojeno: true, v_rozhovoru: false }),
    hlasy: () => [], oddeleni: () => ['Odběry'], vydany: () => false, zmena: jadro.notifyChange,
    nalehave: () => {}, vycistit: async () => true, najit: async () => ({ ok: true }),
  });
  t.after(async () => {
    await smazatTelefon();
    rodice.zastavit();
    await brana.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await brana.register(rodice.branaRoutes);
  await brana.register(zapujcky.branaRoutes);
  await brana.ready();
  propojit(brana, rodice, zapujcky);

  const v = kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry' });
  const pozvanka = precistQr(JSON.stringify(rodice.sluzba.pozvat(v.id).qr), 'navsteva');
  await navsteva.pripojitKodem(pozvanka.url, pozvanka.kod);
  await overit(() => navsteva.stavNavstevy().spojeni === 'ano', 'Čekající návštěva');
  assert.equal(navsteva.stavNavstevy().max, null);
  postup.dokoncitKrok('odber', 'priprava');
  postup.ulozitPlan({ divat: 'divat', pomoc: ['dychat'], ruka: 'maminka' });
  assert.equal(kniha.podleId(v.id).plan, null);
  navsteva.sdiletPripravu(postup.ziskat().vazba);
  await overit(() => !postup.ziskat().fronta, 'Odeslání přípravy');
  assert.equal(kniha.podleId(v.id).plan.zdroj, 'domov');
  assert.equal(navsteva.stavNavstevy().plan, kniha.podleId(v.id).plan.text);
  assert.deepEqual(navsteva.stavNavstevy().pripraveno, ['priprava']);

  const medvidek = {
    zarizeni: 'hugo-02', nazev_zarizeni: 'Fanda', oddeleni: 'Odběry', umisteni: 'pokoj 1', vysetreni: 'odber', jazyk: 'cs',
  };
  kniha.vydat({ ...medvidek, dite_jmeno: 'Ema', dite_vek: '6' }, v.id);
  kniha.faze(medvidek, 'gumicka', hodiny.ted);
  kniha.strach(medvidek, { hodnota: 3, kdy: 'pred' }, hodiny.ted);
  rodice.sluzba.soulad();
  assert.equal(navsteva.stavNavstevy().krok, 'gumicka');
  assert.equal(navsteva.stavNavstevy().strachPred, 3);

  const ucty = zapujcky.sluzba.ucty;
  const ucet = ucty.vytvorit({ jmeno: 'Test', dite: 'Ema', oddeleni: 'Odběry' });
  const aktivace = precistQr(JSON.stringify(ucty.aktivace(ucet.id).qr), 'domov');
  const pin = '120456';
  await doma.aktivovat(aktivace.url, aktivace.kod, pin);
  await overit(() => doma.stavDomova().medvidek === null && doma.stavDomova().spojeni === 'ano', 'Účet bez zápůjčky');
  const termin = new Date(hodiny.ted + 2 * 86400000).toISOString().slice(0, 10);
  await zapujcky.sluzba.pujcit('hugo-01', ucet.id, termin);
  await overit(() => doma.stavDomova().nastaveni, 'Živá změna zápůjčky');
  await doma.ulozitNastaveni({ jas: 45, hlasitost: 30, jazyk: 'sk' });
  assert.equal(doma.stavDomova().nastaveni.jas, 45);
  assert.equal(doma.stavDomova().nastaveni.hlasitost, 30);
  assert.equal(doma.stavDomova().nastaveni.jazyk, 'sk');
  assert.ok(doma.neprectene(doma.stavDomova()));
  await doma.precteno();
  assert.equal(doma.neprectene(doma.stavDomova()), 0);

  telefon.appState.zmenit('background');
  assert.equal(doma.stavDomova().odemceno, false);
  assert.equal(doma.stavDomova().schranka.length, 0);
  assert.equal(navsteva.stavNavstevy().spojeni, 'ano');
  telefon.appState.zmenit('active');
  await assert.rejects(doma.odemknout('444444'), (e) => e.status === 401);
  await doma.odemknout(pin);
  await overit(() => doma.stavDomova().spojeni === 'ano', 'Nové přihlášení');
  assert.ok((await doma.najit()).ok);

  // Vyšetření skončí těsně před zápisem, klient ještě nedostal událost hotovo.
  kniha.faze(medvidek, 'hotovo', hodiny.ted + 1000);
  kniha.strach(medvidek, { hodnota: 0, kdy: 'po' }, hodiny.ted + 2000);
  postup.dokoncitKrok('odber', 'gumicka');
  assert.ok(postup.ziskat().fronta);
  assert.equal(await navsteva.odeslatPripravu(), false);
  await overit(() => navsteva.stavNavstevy().strachPo === 0, 'Výsledek po zamítnutí zápisu');
  assert.equal(navsteva.stavNavstevy().pozdniZmena, true);
  assert.equal(postup.ziskat().fronta, null);
  assert.equal(postup.ziskat().sdileni, false);
  assert.deepEqual(kniha.podleId(v.id).priprava.map((p) => p.krok), ['priprava']);

  const nova = rodice.sluzba.pozvat(v.id).qr;
  await overit(() => !postup.ziskat().navsteva, 'Zneplatnění původní pozvánky');
  await navsteva.pripojitKodem(nova.url, nova.kod);
  await overit(() => navsteva.stavNavstevy().spojeni === 'ano', 'Opětovné připojení');
  assert.equal(navsteva.stavNavstevy().stav, 'hotovo');
  assert.equal(navsteva.stavNavstevy().pozdniZmena, false);
  rodice.sluzba.zneplatnit(v.id);
  await overit(() => !postup.ziskat().navsteva, 'Odpojení od návštěvy');
  assert.equal(doma.stavDomova().odemceno, true);
  ucty.odhlasit(ucet.id);
  await overit(() => !doma.stavDomova().odemceno, 'Odpojení domácího účtu');
  assert.equal(await smazatTelefon(), true);
  assert.equal(telefon.disk.size + telefon.klicenka.size + telefon.pozadi.size, 0);
  assert.ok(telefon.TestSocket.vsechny.every((s) => s.zavreny));
});
