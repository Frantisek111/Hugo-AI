import fs from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server(volny = false) {
  const s = await testovaciServer({ volny });
  servery.push(s);
  return s;
}
const post = (s: TestovaciServer, url: string, payload?: object, headers: Record<string, string> = {}) =>
  s.app.inject({ method: 'POST', url, payload, headers: { ...s.sestra, ...headers } });
const VYDAT = { jmeno: ' Ola ', vek: '7', vysetreni: 'uzv', umisteni: 'Sonografie 2', zacit: true };

describe('Vydat dítěti', () => {
  it('dokud připojený medvídek nepotvrdí klid mimo rozhovor, návštěva dál čeká', async () => {
    const s = await server(true);
    const id = 'hugo-01';
    const navsteva = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', oddeleni: 'Odběry', vysetreni: 'uzv' }).id;
    s.link.pripojene.add(id);
    for (const stav of [null, 'start', 'wifi', 'chyba', 'mluví', 'přemýšlí', 'poslouchá', 'klid'] as const) {
      s.link.zive.set(id, { stav, v_rozhovoru: stav === 'klid' });
      const r = await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva });
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toContain('v klidu');
    }
    expect(s.navstevy.podleId(navsteva)?.stav).toBe('ceka');
    expect(s.zarizeni().CHILD_NAME).toBe('');
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    s.link.zive.clear();
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva })).statusCode).toBe(200);
  });

  it('v ostrém provozu nové vydání vyžaduje spojení, vrácení lze uložit i po výpadku', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    try {
      for (const id of ['hugo-01', 'hugo-02']) {
        expect((await post(s, '/api/zarizeni/' + id + '/vydat', VYDAT)).statusCode).toBe(409);
      }
      expect(s.link.prikazy).toEqual([]);
      s.link.pripojene.add('hugo-01');
      expect((await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).statusCode).toBe(200);
      const navsteva = s.navstevy.aktivni('hugo-01')!.id;
      s.link.pripojene.clear();
      expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva })).json()).toMatchObject({ ok: true, odlozeno: true });
      expect(s.zarizeni().CHILD_NAME).toBe('');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('uloží dítě do yaml, vyčistí předchozí přepisy a pošle vydat', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true, zprava: '', odlozeno: false }]);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', CHILD_AGE: '7', PROCEDURE: 'uzv', umisteni: 'Sonografie 2', pamet: [] });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vydat', jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: true, jazyk: 'cs', pas: false }]]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toContain('# Ručně psaný soubor');
  });

  it('PAS (autismus): uloží se u medvídka, jde ve „vydat“ a Odepnout pacienta ho vypne', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: true });
    expect(s.zarizeni().pas).toBe(true);
    expect(s.link.prikazy[0]?.[1]).toMatchObject({ prikaz: 'vydat', pas: true });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: 'ano' })).statusCode).toBe(400);
    await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(s.zarizeni().pas).toBe(false);
  });

  it('vydání k čekající návštěvě: dítě z IRIS vybrané při založení návštěvy jde do návštěvy i bez fhir_patient v těle', async () => {
    const s = await server(true);
    s.link.pripojene.add('hugo-01');
    const oddeleni = s.zarizeni().oddeleni;
    const n = s.navstevy.naplanovat({ jmeno: 'Ema', vek: '5', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jmeno: 'Ema', vek: '5', navsteva: n.id });
    expect(r.statusCode).toBe(200);
    expect(s.navstevy.podleId(n.id)).toMatchObject({ stav: 'probiha', zarizeni: 'hugo-01', fhir_patient: '2665' });
    await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: n.id });
    const m = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva: m.id, fhir_patient: '2669' })).statusCode).toBe(409);
    expect(s.navstevy.podleId(m.id)).toMatchObject({ stav: 'ceka', fhir_patient: '2665' });
  });

  it('nepřipojí plán jinému dítěti, na jiném oddělení ani po uzavření', async () => {
    const s = await server(true);
    const { id } = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni: 'Odběry' });
    const vydat = (data: object = {}, zarizeni = 'hugo-01', headers = s.sestra) =>
      post(s, '/api/zarizeni/' + zarizeni + '/vydat', { ...VYDAT, navsteva: id, ...data }, headers);
    for (const zmena of [{ jmeno: 'Ema' }, { vek: '5' }, { vysetreni: 'ekg' }, { fhir_patient: '2665' }]) {
      expect((await vydat(zmena)).statusCode).toBe(409);
    }
    expect((await vydat({}, 'hugo-02', s.spravce)).statusCode).toBe(409);
    expect((await vydat({}, 'hugo-02', s.ucty.hlavicky('sestra', ['EKG']))).statusCode).toBe(403);
    s.navstevy.uzavrit(id);
    expect((await vydat()).statusCode).toBe(409);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.zarizeni().CHILD_NAME).toBe('');
  });

  it('nedovolí přepsat starší údaje, aktivní návštěvu ani vrátit jiné dítě', async () => {
    const s = await server();
    const vydat = () => post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect((await vydat()).statusCode).toBe(409);
    expect(s.zarizeni().CHILD_NAME).toBe('Ema');
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: null })).statusCode).toBe(200);
    expect((await vydat()).statusCode).toBe(200);
    const n = s.navstevy.aktivni('hugo-01')!;
    expect((await vydat()).statusCode).toBe(409);
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: n.id })).statusCode).toBe(200);
    expect((await vydat()).statusCode).toBe(200);
    for (const navsteva of [null, n.id]) {
      expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva })).statusCode).toBe(409);
    }
    expect((await post(s, '/api/zarizeni/hugo-01/vratit', { navsteva: 'x' })).statusCode).toBe(400);
    expect(s.navstevy.aktivni('hugo-01')!.id).not.toBe(n.id);
    expect(s.zarizeni().CHILD_NAME).toBe('Ola');
    expect(s.link.prikazy).toHaveLength(4);
  });

  it('při chybě zápisu návštěvy obnoví původní konfiguraci a nic nepošle', async () => {
    const s = await server(true);
    const pred = s.zarizeni();
    s.navstevy.vydat = () => { throw new Error('Zápis selhal.'); };
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect(r.statusCode).toBe(500);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('po vydání propojené návštěvy chrání dítě i přesun na jiné oddělení', async () => {
    const s = await server(true);
    const { id } = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni: 'Odběry' });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva: id })).statusCode).toBe(200);
    for (const payload of [{ CHILD_NAME: 'Ema' }, { oddeleni: 'EKG' }, { CHILD_AGE: '8' }, { PROCEDURE: 'ekg' }]) {
      const r = await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers: s.spravce, payload });
      expect(r.statusCode).toBe(409);
    }
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', oddeleni: 'Odběry' });
    expect(s.navstevy.podleId(id)).toMatchObject({ dite_jmeno: 'Ola', oddeleni: 'Odběry' });
  });

  it.each([
    ['offline', (s: TestovaciServer) => { s.link.pripojene.clear(); }, /^Medvídek je odpojený\. Údaje jsou uložené a pošlou se po připojení\.$/],
    ['neodpověděl', (s: TestovaciServer) => { s.link.pripojene.add('hugo-01'); s.link.odpoved = { ok: false, zprava: 'Medvídek neodpověděl.' }; }, /^Medvídek příkaz zatím nepotvrdil\..*po připojení\.$/],
  ])('medvídek %s → uloženo a odloženo (ok, ať UI neukáže chybu)', async (_n, nastav, zprava) => {
    const s = await server(true);
    nastav(s);
    const r = (await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).json();
    expect(r).toMatchObject({ ok: true, odlozeno: true });
    expect(r.zprava).toMatch(zprava);
    expect(s.zarizeni().CHILD_NAME).toBe('Ola');
  });

  it('nespárované zařízení: údaje se uloží a odpověď to řekne', async () => {
    const s = await server();
    const r = (await post(s, '/api/zarizeni/hugo-02/vydat', VYDAT)).json();
    expect(r).toMatchObject({ ok: true, odlozeno: true });
    expect(r.zprava).toMatch(/spárovan/);
  });

  it('špatné údaje 400 česky, neznámé zařízení 404, rozbitý yaml 409 bez mazání dat', async () => {
    const s = await server();
    for (const telo of [{ ...VYDAT, jmeno: 'x'.repeat(41) }, { ...VYDAT, vek: '40' }, { ...VYDAT, vysetreni: 'rtg' }, { jmeno: 'A' }]) {
      const r = await post(s, '/api/zarizeni/hugo-01/vydat', telo);
      expect(r.statusCode).toBe(400);
      expect(r.json().chyba).toBeTruthy();
    }
    expect((await post(s, '/api/zarizeni/hugo-09/vydat', VYDAT)).statusCode).toBe(404);
    fs.appendFileSync(s.soubory.devices, '  - [rozbité\n');
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT)).statusCode).toBe(409);
    expect(s.volaniFaze2).toEqual([]);
    expect(s.link.prikazy).toEqual([]);
  });
});

describe('Vrátit', () => {
  it('smaže jméno, věk a paměť (obnoví výchozí vyšetření), data fáze 2 a pošle vratit', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(r.json()).toEqual({ ok: true, zprava: '', odlozeno: false });
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pamet: [], PROCEDURE: s.store.getSettings().vychozi.PROCEDURE });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });

  it('offline → odloženo; příkaz jde přes link, který si smazání paměti zapamatuje', async () => {
    const s = await server();
    expect((await post(s, '/api/zarizeni/hugo-01/vratit')).json()).toMatchObject({ ok: true, odlozeno: true });
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });

  it('starší „Nové dítě" dělá totéž a medvídkovi taky smaže paměť', async () => {
    const s = await server();
    const r = await post(s, '/api/zarizeni/hugo-01/nove-dite');
    expect(r.json()).toMatchObject({ id: 'hugo-01', CHILD_NAME: '' });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vratit' }]]);
  });
});

describe('jednoduché příkazy', () => {
  it('najít, začít, ukončit a hlasitost smí sestra', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    for (const telo of [{ prikaz: 'najit' }, { prikaz: 'zacit' }, { prikaz: 'ukoncit' }, { prikaz: 'hlasitost', hodnota: 55 }]) {
      expect((await post(s, '/api/zarizeni/hugo-01/prikaz', telo)).json()).toEqual({ ok: true, zprava: '' });
    }
    expect(s.link.prikazy.map(([, p]) => p)).toEqual([{ prikaz: 'najit' }, { prikaz: 'zacit' }, { prikaz: 'ukoncit' }, { prikaz: 'hlasitost', hodnota: 55 }]);
  });

  it('restart jen správce; offline 409; odmítnutí medvídkem se vrátí; nesmysl 400', async () => {
    const s = await server();
    const offline = await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'najit' });
    expect([offline.statusCode, offline.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    expect(s.link.prikazy).toEqual([]);
    s.link.pripojene.add('hugo-01');
    expect((await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce)).statusCode).toBe(200);
    s.link.odpoved = { ok: false, zprava: 'rozhovor už běží' };
    expect((await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'zacit' })).json()).toEqual({ ok: false, zprava: 'rozhovor už běží' });
    for (const telo of [{ prikaz: 'vydat' }, { prikaz: 'odparovat' }, { prikaz: 'ota', url: 'http://x' }, { prikaz: 'hlasitost' }, { prikaz: 'hlasitost', hodnota: 101 }, {}]) {
      expect((await post(s, '/api/zarizeni/hugo-01/prikaz', telo)).statusCode).toBe(400);
    }
    expect((await post(s, '/api/zarizeni/hugo-09/prikaz', { prikaz: 'najit' })).statusCode).toBe(404);
  });

  it('odpojení během restartu vrátí 409 bez zápisu do činností', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    s.link.odpoved = { ok: false, zprava: 'Medvídek je odpojený.' };
    const r = await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'restart' }]]);
    expect([r.statusCode, r.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
    expect(s.ucty.zaznamy).toEqual([]);
  });

  it('restart a hlasitost jdou do záznamu činností, najít ne; offline se nezapíše nic', async () => {
    const s = await server();
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'hlasitost', hodnota: 40 });
    expect(s.ucty.zaznamy).toEqual([]);
    s.link.pripojene.add('hugo-01');
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'najit' });
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'hlasitost', hodnota: 40 });
    await post(s, '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }, s.spravce);
    expect(s.ucty.zaznamy.map((z) => [z.akce, z.popis])).toEqual([
      ['nastaveni_zmeneno', expect.stringMatching(/hlasitost 40 %$/)],
      ['nastaveni_zmeneno', expect.stringMatching(/restart$/)],
    ]);
  });

  it('cizí webová stránka příkazy poslat nemůže', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vratit', undefined, { 'sec-fetch-site': 'cross-site', origin: 'http://evil.example' });
    expect(r.statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
  });
});

describe('Ovládání v ostrém provozu patří původní návštěvě', () => {
  const id = 'hugo-01';
  const url = '/api/zarizeni/' + id;
  afterEach(() => vi.unstubAllEnvs());

  it('neprovede příkaz ani změnu údajů z jiné návštěvy po novém vydání téhož medvídka', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
    const predchozi = s.navstevy.aktivni(id)!.id;
    expect((await post(s, url + '/vratit', { navsteva: predchozi })).statusCode).toBe(200);
    expect((await post(s, url + '/vydat', { ...VYDAT, jmeno: 'Tereza' })).statusCode).toBe(200);
    const nova = s.navstevy.aktivni(id)!.id;
    expect(nova).not.toBe(predchozi);
    const pred = s.zarizeni();
    const pocet = s.link.prikazy.length;
    const cesty: ['POST' | 'PUT' | 'DELETE', string, object][] = [
      ['POST', '/vratit', {}], ['POST', '/nove-dite', {}],
      ['POST', '/prikaz', { prikaz: 'zacit' }], ['POST', '/prikaz', { prikaz: 'hlasitost', hodnota: 19 }],
      ['POST', '/faze', { faze: 'priprava' }], ['POST', '/souhrn', {}], ['POST', '/jazyk', { jazyk: 'uk' }],
      ['POST', '/rict', { text: 'Návrh pro první dítě', hlas: 'sestra' }], ['POST', '/kontext', { text: 'Původní profil' }],
      ['DELETE', '/pamet', {}], ['DELETE', '/pamet/0', {}], ['PUT', '', { umisteni: 'Jiný pokoj' }],
    ];
    for (const [method, cesta, telo] of cesty) {
      for (const navsteva of [undefined, null, predchozi]) {
        const payload = { ...telo, navsteva };
        const r = await s.app.inject({ method, url: url + cesta, payload, headers: s.sestra });
        expect(r.statusCode, method + ' ' + cesta + ' ' + r.payload).toBe(409);
        expect(r.json().chyba).toContain('Návštěva se mezitím změnila');
        expect(r.payload).not.toContain('Tereza');
      }
    }
    expect(s.navstevy.aktivni(id)?.id).toBe(nova);
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toHaveLength(pocet);
    expect(s.link.configy).toEqual([]);

    expect((await post(s, url + '/rict', { navsteva: nova, text: 'Ahoj', hlas: 'sestra' })).statusCode).toBe(200);
    expect((await post(s, url + '/prikaz', { navsteva: nova, prikaz: 'hlasitost', hodnota: 44 })).statusCode).toBe(200);
    expect(s.link.prikazy.slice(-2)).toEqual([
      [id, { prikaz: 'rict', text: 'Ahoj', hlas: 'sestra' }], [id, { prikaz: 'hlasitost', hodnota: 44 }],
    ]);
    expect((await post(s, url + '/kontext', { navsteva: nova, text: 'Pohádka o lišce.' })).statusCode).toBe(200);
    expect(s.link.configy).toEqual([[id, { kontext: 'Pohádka o lišce.' }]]);
  });

  it('nelze obejít vydání úpravou nastavení nebo odstranit přiřazeného medvídka', async () => {
    const s = await server(true);
    vi.stubEnv('NODE_ENV', 'production');
    s.link.pripojene.add(id);
    const upravit = (payload: object) => s.app.inject({ method: 'PUT', url, payload, headers: s.spravce });
    for (const zmena of [{ CHILD_NAME: 'Petr' }, { CHILD_AGE: '5' }, { pas: true }, { pamet: ['Tajné'] }, { mac: '01:02:03:04:05:06' }]) {
      expect((await upravit({ ...zmena, navsteva: null })).statusCode).toBe(409);
    }
    expect((await upravit({ umisteni: 'Jiná ordinace', navsteva: null })).statusCode).toBe(200);
    expect(s.zarizeni()).not.toHaveProperty('navsteva');
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
    const navsteva = s.navstevy.aktivni(id)!.id;
    expect((await upravit({ navsteva, PROCEDURE: 'ekg' })).statusCode).toBe(409);
    expect((await s.app.inject({ method: 'DELETE', url, headers: s.spravce })).statusCode).toBe(409);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', PROCEDURE: 'uzv' });
    expect(s.navstevy.aktivni(id)?.id).toBe(navsteva);
  });

  it('při chybě zápisu pokynu k vrácení neuvolní medvídka ani neuzavře návštěvu', async () => {
    const s = await server(true);
    s.link.pripojene.add(id);
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
    const navsteva = s.navstevy.aktivni(id)!.id;
    const pred = s.zarizeni();
    s.link.pripravitVraceni = () => { throw new Error('Zápis není možný'); };
    for (const cesta of ['/vratit', '/nove-dite']) {
      expect((await post(s, url + cesta, { navsteva })).statusCode).toBe(500);
      expect(s.zarizeni()).toEqual(pred);
      expect(s.navstevy.aktivni(id)?.id).toBe(navsteva);
    }
    expect(s.link.prikazy).toHaveLength(1);
  });

  it('po neověřeném smazání paměti čeká i při hlášeném klidu, nové vydání dovolí až po potvrzení', async () => {
    const s = await server(true);
    s.link.pripojene.add(id);
    for (const nepotvrzeno of ['vratit', 'vydat', 'odparovat'] as const) {
      s.link.zive.set(id, { stav: 'klid', nepotvrzeno });
      expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(409);
      expect((await post(s, url + '/rict', { navsteva: null, text: 'Ahoj', hlas: 'hugo' })).statusCode).toBe(409);
      expect((await s.app.inject({ method: 'DELETE', url, headers: s.spravce })).statusCode).toBe(409);
      expect(s.navstevy.aktivni(id)).toBeUndefined();
      expect(s.link.prikazy).toEqual([]);
    }
    s.link.zive.clear();
    expect((await post(s, url + '/vydat', VYDAT)).statusCode).toBe(200);
  });
});
