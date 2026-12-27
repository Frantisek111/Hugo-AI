/** Volitelná kontrola rodinné aplikace s místním Centrem. Nepoužívá síť ani data nemocnice. */
const assert = require('node:assert/strict');
const { test } = require('node:test');
const telefon = require('./nativni.ts');
const postup = require('../src/store/store.ts');
const navsteva = require('../src/net/zive.ts');
const doma = require('../src/net/domov.ts');
const { precistQr } = require('../src/net/api.ts');
const { smazatTelefon } = require('../src/net/soukromi.ts');

const { centrum, adresa, overit, sestava } = require('./rodiny.cjs');
const Fastify = centrum('fastify');
const { moznostiTerminu } = centrum('./src/client/lib/termin.ts');
const { terminNavstevy } = require('../src/screens/rodic/termin.ts');
const { denVraceni } = require('../src/screens/rodic/domov/denVraceni.ts');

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
        this.onopen?.();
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
  const { hodiny, kniha, rodice, zapujcky } = sestava(t);
  t.after(() => brana.close());
  const oznaceni = [];
  brana.addHook('preHandler', async (req) => {
    if (req.url !== '/api/rodic/upozorneni/precteno') return;
    oznaceni.push(req.body);
    if (oznaceni.length === 1) {
      // Telefon už výběr odeslal, ale Centrum ho zatím nezapsalo. Nová zpráva nesmí být přečtená.
      zapujcky.sluzba.zprava('hugo-01', {
        typ: 'upozorneni', id: 'pri-cteni', uroven: 'nalehave', prosba: true,
      }, hodiny.ted);
    }
  });
  await brana.register(rodice.branaRoutes);
  await brana.register(zapujcky.branaRoutes);
  await brana.ready();
  propojit(brana, rodice, zapujcky);

  // Skutečný převod formuláře na oddělení a samostatný převod v aplikaci rodiče.
  const volba = moznostiTerminu('25. 10. 2026', '02:30');
  assert.equal(volba.typ, 'dva');
  const v = kniha.naplanovat({ jmeno: 'Ema', vek: '6', vysetreni: 'odber', oddeleni: 'Odběry', cas: volba.druhy });
  const pozvanka = precistQr(JSON.stringify(rodice.sluzba.pozvat(v.id).qr), 'navsteva');
  await navsteva.pripojitKodem(pozvanka.url, pozvanka.kod);
  await overit(() => navsteva.stavNavstevy().spojeni === 'ano', 'Čekající návštěva');
  assert.equal(navsteva.stavNavstevy().max, null);
  assert.equal(postup.ziskat().navsteva.cas, '2026-10-25T01:30:00.000Z');
  assert.equal(terminNavstevy(postup.ziskat().navsteva.cas), '25. 10. 2026 v 02:30 (zimní čas)');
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
  const zapujcka = doma.stavDomova().medvidek.zapujcka;
  assert.equal(zapujcka.den, termin);
  const [rok, mesic, den] = termin.split('-');
  assert.equal(denVraceni(zapujcka), Number(den) + '. ' + Number(mesic) + '. ' + rok);
  assert.equal([...telefon.disk.values()].some((text) => text.includes(volba.druhy)), false);
  await doma.ulozitNastaveni({ jas: 45, hlasitost: 30, jazyk: 'sk' });
  assert.equal(doma.stavDomova().nastaveni.jas, 45);
  assert.equal(doma.stavDomova().nastaveni.hlasitost, 30);
  assert.equal(doma.stavDomova().nastaveni.jazyk, 'sk');
  const vyber = doma.stavDomova().schranka.filter((p) => !p.precteno).map((p) => p.id);
  assert.ok(vyber.length > 0);
  await doma.precteno(undefined, vyber);
  assert.deepEqual(oznaceni, [{ zpravy: vyber }]);
  const novaProsba = doma.stavDomova().nalehave;
  assert.ok(novaProsba && !vyber.includes(novaProsba.id));
  assert.equal(doma.neprectene(doma.stavDomova()), 1);
  assert.equal(zapujcky.sluzba.ja(ucet.id).neprectene, 1);
  await doma.obnovit();
  assert.deepEqual(doma.stavDomova().schranka.filter((p) => !p.precteno).map((p) => p.id), [novaProsba.id]);
  await doma.precteno(novaProsba.id);
  assert.deepEqual(oznaceni, [{ zpravy: vyber }, { id: novaProsba.id }]);
  assert.equal(doma.neprectene(doma.stavDomova()), 0);
  assert.equal(zapujcky.sluzba.ja(ucet.id).neprectene, 0);
  assert.equal(doma.stavDomova().nalehave?.id, novaProsba.id);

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
  // Na stejném telefonu se po připojení nové návštěvy nesmí znovu otevřít návod na odběr.
  const dalsi = kniha.naplanovat({ jmeno: 'Tereza', vek: '9', vysetreni: '', oddeleni: 'Odběry' });
  const bezVykonu = rodice.sluzba.pozvat(dalsi.id).qr;
  await navsteva.pripojitKodem(bezVykonu.url, bezVykonu.kod);
  await overit(() => navsteva.stavNavstevy().spojeni === 'ano', 'Návštěva bez vyšetření');
  assert.equal(postup.ziskat().navsteva.vysetreni, '');
  assert.equal(terminNavstevy(postup.ziskat().navsteva.cas), null);
  assert.equal(postup.ziskat().vysetreni, null);
  assert.deepEqual(navsteva.stavNavstevy().pripraveno, []);
  assert.equal(navsteva.stavNavstevy().krok, null);
  assert.equal(doma.stavDomova().odemceno, true);
  ucty.odhlasit(ucet.id);
  await overit(() => !doma.stavDomova().odemceno, 'Odpojení domácího účtu');
  assert.equal(await smazatTelefon(), true);
  assert.equal(telefon.disk.size + telefon.klicenka.size + telefon.pozadi.size, 0);
  assert.ok(telefon.TestSocket.vsechny.every((s) => s.zavreny));
});
