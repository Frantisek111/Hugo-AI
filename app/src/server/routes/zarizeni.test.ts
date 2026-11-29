import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server() {
  const s = await testovaciServer();
  servery.push(s);
  return s;
}
const post = (s: TestovaciServer, url: string, payload?: object, headers: Record<string, string> = {}) =>
  s.app.inject({ method: 'POST', url, payload, headers: { ...s.sestra, ...headers } });
const VYDAT = { jmeno: ' Ola ', vek: '7', vysetreni: 'uzv', umisteni: 'Sonografie 2', zacit: true };

describe('Vydat dítěti', () => {
  it('uloží dítě do yaml, smaže data předchozího (dřív než se příkaz pošle) a pošle vydat', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', VYDAT);
    expect([r.statusCode, r.json()]).toEqual([200, { ok: true, zprava: '', odlozeno: false }]);
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'Ola', CHILD_AGE: '7', PROCEDURE: 'uzv', umisteni: 'Sonografie 2', pamet: [] });
    expect(s.volaniFaze2).toEqual([['noveDite', 'hugo-01', 0]]);
    expect(s.link.prikazy).toEqual([['hugo-01', { prikaz: 'vydat', jmeno: 'Ola', vek: '7', vysetreni: 'uzv', zacit: true, jazyk: 'cs', pas: false }]]);
    expect(fs.readFileSync(s.soubory.devices, 'utf8')).toContain('# Ručně psaný soubor');
  });

  it('PAS (autismus): uloží se u medvídka, jde ve „vydat“ a Odepnout pacienta ho vypne', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: true });
    expect(s.zarizeni().pas).toBe(true);
    expect(s.link.prikazy[0]?.[1]).toMatchObject({ prikaz: 'vydat', pas: true });
    expect((await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, pas: 'ano' })).statusCode).toBe(400);
    await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(s.zarizeni().pas).toBe(false);
  });

  it('vydání k čekající návštěvě: dítě z IRIS vybrané při založení návštěvy jde do návštěvy i bez fhir_patient v těle', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const oddeleni = s.zarizeni().oddeleni;
    const n = s.navstevy.naplanovat({ jmeno: 'Ema', vek: '5', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    const r = await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, jmeno: 'Ema', vek: '5', navsteva: n.id });
    expect(r.statusCode).toBe(200);
    expect(s.navstevy.podleId(n.id)).toMatchObject({ stav: 'probiha', zarizeni: 'hugo-01', fhir_patient: '2665' });
    // dítě vybrané teď v dialogu má přednost
    const m = s.navstevy.naplanovat({ jmeno: 'Ola', vek: '7', vysetreni: 'uzv', oddeleni, fhir_patient: '2665' });
    await post(s, '/api/zarizeni/hugo-01/vydat', { ...VYDAT, navsteva: m.id, fhir_patient: '2669' });
    expect(s.navstevy.podleId(m.id)?.fhir_patient).toBe('2669');
  });

  it.each([
    ['offline', (s: TestovaciServer) => { s.link.pripojene.clear(); }, /offline/],
    ['neodpověděl', (s: TestovaciServer) => { s.link.pripojene.add('hugo-01'); s.link.odpoved = { ok: false, zprava: 'Medvídek neodpověděl.' }; }, /po připojení/],
  ])('medvídek %s → uloženo a odloženo (ok, ať UI neukáže chybu)', async (_n, nastav, zprava) => {
    const s = await server();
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
  it('smaže jméno, věk a paměť (vyšetření nechá), data fáze 2 a pošle vratit', async () => {
    const s = await server();
    s.link.pripojene.add('hugo-01');
    const r = await post(s, '/api/zarizeni/hugo-01/vratit');
    expect(r.json()).toEqual({ ok: true, zprava: '', odlozeno: false });
    expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pamet: [], PROCEDURE: 'ekg' });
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
    expect([offline.statusCode, offline.json().chyba]).toEqual([409, 'Medvídek je offline.']);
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
