import { afterEach, describe, expect, it } from 'vitest';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const servery: TestovaciServer[] = [];
afterEach(async () => { await Promise.all(servery.splice(0).map((s) => s.app.close())); });
async function server(tajne?: Record<string, string>) {
  const s = await testovaciServer({ tajne });
  servery.push(s);
  return s;
}

describe('přihlášení s rolí', () => {
  it('technik se ověří TECH_PIN, sestra STAFF_PIN a relace nese roli', async () => {
    const s = await server({ STAFF_PIN: '1111', TECH_PIN: '9999' });
    expect((await s.prihlasit('technik', '9999')).json()).toMatchObject({ role: 'technik', jmeno: 'Technik' });
    expect((await s.prihlasit('technik', '1111')).statusCode).toBe(401);
    expect((await s.prihlasit('sestra', '1111')).json()).toMatchObject({ role: 'sestra' });
    expect((await s.prihlasit('sestra', '9999')).statusCode).toBe(401);
  });

  it('bez TECH_PIN platí pro technika STAFF_PIN; bez obou stačí jméno', async () => {
    const s = await server({ STAFF_PIN: '1111' });
    expect((await s.prihlasit('technik', '')).statusCode).toBe(401);
    expect((await s.prihlasit('technik', '1111')).statusCode).toBe(200);
    const bez = await server();
    expect((await bez.prihlasit('technik')).json().role).toBe('technik');
  });

  it('bez role je to sestra a neznámá role neprojde', async () => {
    const s = await server();
    const r = await s.app.inject({ method: 'POST', url: '/api/relace', payload: { jmeno: 'Jana', pin: '' } });
    expect(r.json().role).toBe('sestra');
    expect((await s.app.inject({ method: 'POST', url: '/api/relace', payload: { jmeno: 'J', pin: '', role: 'admin' } })).statusCode).toBe(400);
  });

  it('změna PINu technika zneplatní jeho relaci, relaci sestry ne', async () => {
    const s = await server({ STAFF_PIN: '1111', TECH_PIN: '9999' });
    const technik = await s.hlavicky('technik', '9999');
    const sestra = await s.hlavicky('sestra', '1111');
    s.tajne.TECH_PIN = '8888';
    expect((await s.app.inject({ method: 'GET', url: '/api/tajne', headers: technik })).statusCode).toBe(403);
    expect(s.relace.over(sestra['x-hugo-relace'])).toMatchObject({ role: 'sestra' });
  });
});

const JEN_TECHNIK: ['GET' | 'PUT' | 'POST' | 'DELETE', string, unknown?][] = [
  ['GET', '/api/tajne'],
  ['PUT', '/api/tajne/TECH_PIN', { hodnota: '0000' }],
  ['PUT', '/api/nastaveni', { oddeleni: ['Nové'] }],
  ['POST', '/api/system/otevrit-slozku'],
  ['GET', '/api/zarizeni/hugo-01/export'],
  ['GET', '/api/zarizeni/hugo-01/config.h'],
  ['GET', '/api/zarizeni/hugo-01/config.h?stahnout=1'],
  ['GET', '/api/zarizeni/hugo-01/config'],
  ['POST', '/api/zarizeni/hugo-01/zapsat-firmware'],
  ['GET', '/api/firmware'],
  ['POST', '/api/firmware'],
  ['DELETE', '/api/firmware/hugo.bin'],
  ['POST', '/api/zarizeni/hugo-01/ota', { soubor: 'hugo.bin' }],
  ['POST', '/api/zarizeni/hugo-01/prikaz', { prikaz: 'restart' }],
  ['DELETE', '/api/zarizeni/hugo-01'],
  ['PUT', '/api/zarizeni/hugo-01', { MIC_GAIN_DB: 30 }],
  ['PUT', '/api/zarizeni/hugo-01', { mac: 'AA:BB:CC:DD:EE:FF' }],
  ['PUT', '/api/zarizeni/hugo-01', { CHILD_NAME: 'Ola', LLM_MODEL: 'claude-sonnet-5-5' }],
];

describe('jen pro technika', () => {
  it.each(JEN_TECHNIK)('%s %s: bez relace i se sestrou 403 česky a nic se nezmění', async (method, url, payload) => {
    const s = await server({ STAFF_PIN: '1111', TECH_PIN: '9999' });
    s.link.pripojene.add('hugo-01');
    const pred = s.zarizeni();
    for (const headers of [{}, await s.hlavicky('sestra', '1111'), { 'x-hugo-relace': 'vymyslena' }]) {
      const r = await s.app.inject({ method, url, headers, payload: payload as object | undefined });
      expect([r.statusCode, r.json().chyba]).toEqual([403, 'Tato akce vyžaduje přihlášení technika.']);
    }
    expect(s.zarizeni()).toEqual(pred);
    expect(s.link.prikazy).toEqual([]);
    expect(s.volaniFaze2).toEqual([]);
  });

  it('technik smí číst klíče, měnit nastavení i technická pole zařízení', async () => {
    const s = await server({ TECH_PIN: '9999' });
    const headers = await s.hlavicky('technik', '9999');
    expect((await s.app.inject({ method: 'GET', url: '/api/tajne', headers })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'PUT', url: '/api/nastaveni', headers, payload: { oddeleni: ['Nové'] } })).statusCode).toBe(200);
    const r = await s.app.inject({ method: 'PUT', url: '/api/zarizeni/hugo-01', headers, payload: { MIC_GAIN_DB: 30 } });
    expect(r.json().MIC_GAIN_DB).toBe(30);
    expect((await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/export', headers })).statusCode).toBe(200);
    expect((await s.app.inject({ method: 'DELETE', url: '/api/zarizeni/hugo-02', headers })).statusCode).toBe(200);
    expect(s.volaniFaze2).toEqual([['smazano', 'hugo-02', 0]]);
  });

  it('sestra bez přihlášení upraví údaje o medvídkovi, dítěti a hlasitost – i když pošle nezměněná technická pole', async () => {
    const s = await server({ STAFF_PIN: '1111' });
    const r = await s.app.inject({
      method: 'PUT', url: '/api/zarizeni/hugo-01',
      payload: { nazev: 'Bruno II', umisteni: 'pokoj 5', poznamka: 'x', CHILD_NAME: 'Ola', CHILD_AGE: '7', PROCEDURE: 'uzv', DEFAULT_VOLUME: 40, MIC_GAIN_DB: s.zarizeni().MIC_GAIN_DB, mac: s.zarizeni().mac },
    });
    expect(r.statusCode).toBe(200);
    expect(s.zarizeni()).toMatchObject({ nazev: 'Bruno II', CHILD_NAME: 'Ola', DEFAULT_VOLUME: 40 });
  });

  it('config.h jde stáhnout odkazem: náhled vydá technikovi lístek v cookie jen pro tohle zařízení', async () => {
    const s = await server({ TECH_PIN: '9999' });
    const headers = await s.hlavicky('technik', '9999');
    const nahled = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/export', headers });
    const cookie = String(nahled.headers['set-cookie']);
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Strict/);
    expect(cookie).toContain('Path=/api/zarizeni/hugo-01/config.h');
    const listek = cookie.split(';')[0];
    const stahnout = (url: string) => s.app.inject({ method: 'GET', url, headers: { cookie: listek } });
    expect((await stahnout('/api/zarizeni/hugo-01/config.h?stahnout=1')).statusCode).toBe(200);
    expect((await stahnout('/api/zarizeni/hugo-02/config.h?stahnout=1')).statusCode).toBe(403);
    expect((await stahnout('/api/zarizeni/hugo-01/export')).statusCode).toBe(403);
    expect((await s.app.inject({ method: 'PUT', url: '/api/nastaveni', headers: { cookie: listek }, payload: {} })).statusCode).toBe(403);
    s.hodiny.ted += 16 * 60_000;
    expect((await stahnout('/api/zarizeni/hugo-01/config.h?stahnout=1')).statusCode).toBe(403);
    // lístek přestane platit i se změnou PINu
    const novy = String((await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/export', headers: await s.hlavicky('technik', '9999') })).headers['set-cookie']).split(';')[0];
    s.tajne.TECH_PIN = '1234';
    expect((await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/config.h?stahnout=1', headers: { cookie: novy } })).statusCode).toBe(403);
  });
});
