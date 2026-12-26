import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import Fastify from 'fastify';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { adresaOddeleni, jeMobilniHost, mobilniPristup } from './mobil.js';
import { requireLocalRequest } from './routes/stav.js';
import { pouzitUcty, strazceApi } from './ucty/pristup.js';
import { uctyRoutes } from './ucty/routes.js';
import { HESLO, testovaciUcty } from './ucty/testovaci.js';

// hermeticky: app/.env (třeba HUGO_MOBIL=1 na počítači oddělení) test neovlivní, platí jen process.env z testu
vi.mock('./secrets.js', async (puvodniModul) => ({
  ...(await puvodniModul<typeof import('./secrets.js')>()),
  getSecret: (klic: string) => process.env[klic] ?? '',
}));

const ADRESY = new Set(['192.168.1.50']);
afterEach(() => vi.unstubAllEnvs());

describe('mobilní přístup (aplikace pro Android)', () => {
  it('výchozí vypnuto: adresa v síti neprojde', () => {
    vi.stubEnv('HUGO_MOBIL', undefined);
    expect(jeMobilniHost('192.168.1.50:5173', ADRESY)).toBe(false);
  });

  it('zapnuto: jen IPv4 tohoto počítače, ne cizí adresa ani doménové jméno', () => {
    vi.stubEnv('HUGO_MOBIL', '1');
    expect(jeMobilniHost('192.168.1.50:5173', ADRESY)).toBe(true);
    expect(jeMobilniHost('192.168.1.51:5173', ADRESY)).toBe(false);
    expect(jeMobilniHost('evil.example:5173', ADRESY)).toBe(false);
    expect(jeMobilniHost('192.168.1.50.evil.example', ADRESY)).toBe(false);
  });

  it('ochrana místního API: localhost vždy, cizí jméno nikdy, cizí Origin nikdy', () => {
    vi.stubEnv('HUGO_MOBIL', '1');
    const pozadavek = (host: string, origin?: string) => ({ headers: { host, ...(origin ? { origin } : {}) } }) as never;
    expect(() => requireLocalRequest(pozadavek('127.0.0.1:5173'))).not.toThrow();
    expect(() => requireLocalRequest(pozadavek('evil.example:5173'))).toThrow();
    expect(() => requireLocalRequest(pozadavek('127.0.0.1:5173', 'http://evil.example'))).toThrow();
  });
});

describe('hotové Centrum za místní TLS proxy', () => {
  const host = 'centrum.nemocnice.example:8443';
  const telefon = { host, origin: 'https://' + host };
  const pc = { host: '127.0.0.1:8787', origin: 'http://127.0.0.1:8787' };
  beforeEach(() => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('HUGO_MOBIL', '1');
    vi.stubEnv('HUGO_MOBIL_ORIGIN', telefon.origin);
  });

  it('povolí výhradně zadanou adresu HTTPS, jen s výslovným souhlasem', () => {
    expect(jeMobilniHost(host)).toBe(true);
    for (const jiny of ['centrum.nemocnice.example', host + '0', '192.168.1.50:5173', '192.168.1.50']) {
      expect(jeMobilniHost(jiny, ADRESY)).toBe(false);
    }
    vi.stubEnv('HUGO_MOBIL_ORIGIN', 'https://Centrum.Nemocnice.Example:443/');
    expect(adresaOddeleni()).toBe('https://centrum.nemocnice.example');
    vi.stubEnv('HUGO_MOBIL_ORIGIN', 'https://192.168.1.50');
    expect(jeMobilniHost('192.168.1.50')).toBe(true);
    for (const hodnota of ['0', 'ano', 'true', undefined]) {
      vi.stubEnv('HUGO_MOBIL', hodnota);
      expect(jeMobilniHost('192.168.1.50', ADRESY)).toBe(false);
    }
  });

  it('neplatná adresa neotevře ani testovací přístup v síti', () => {
    for (const adresa of [
      undefined, '', 'http://' + host, 'https://*.example', 'https://localhost', 'https://x.localhost',
      'https://127.0.0.1', 'https://[::1]', 'https://127.1', 'https://0.0.0.0', 'https://0x7f000001',
      'https://osoba@' + host, 'https://-chybne.example', 'https://.example', 'https://a.example:65536',
      'https://a.example:0', telefon.origin + '/web', telefon.origin + '?', telefon.origin + '#',
    ]) {
      vi.stubEnv('HUGO_MOBIL_ORIGIN', adresa);
      expect(mobilniPristup(), adresa).toBe(false);
      expect(jeMobilniHost('192.168.1.50:5173', ADRESY)).toBe(false);
    }
  });

  it('na skutečných cestách účtu kontroluje protistranu, Host, Origin a místní správu i za proxy', async () => {
    const sluzba = testovaciUcty();
    const app = Fastify();
    try {
      app.addHook('onRequest', strazceApi);
      await app.register(uctyRoutes(sluzba.sluzba));
      const url = '/api/ucet/stav';
      const proxy = { 'x-forwarded-host': pc.host, 'x-forwarded-for': '127.0.0.1', 'x-forwarded-proto': 'http' };
      for (const headers of [
        { host, origin: 'http://' + host }, { host, origin: 'null' }, { host, origin: pc.origin },
        { ...telefon, 'sec-fetch-site': 'cross-site' }, { ...pc, ...proxy }, { ...pc, forwarded: 'host=' + host },
        { ...pc, origin: telefon.origin }, { host: 'cizi.example', 'x-forwarded-host': host },
      ]) expect((await app.inject({ url, headers })).statusCode).toBe(403);
      for (const headers of [telefon, pc]) {
        expect((await app.inject({ url, remoteAddress: '192.0.2.4', headers })).statusCode).toBe(403);
        expect((await app.inject({ url, headers: { host: headers.host } })).statusCode).toBe(200);
      }
      const headers = { ...telefon, ...proxy };
      const zakaz = await app.inject({ method: 'POST', url: '/api/ucet/prvni-spravce', headers });
      expect(zakaz.statusCode).toBe(403);
      expect(zakaz.headers['set-cookie']).toBeUndefined();
      const { osobni_cislo } = sluzba.uzivatel('spravce');
      const prihlasit = { method: 'POST' as const, url: '/api/ucet/prihlasit', payload: { osobni_cislo, heslo: HESLO } };
      const mistni = await app.inject({ ...prihlasit, headers: pc });
      expect(mistni.statusCode).toBe(200);
      expect(mistni.headers['set-cookie']).not.toContain('Secure');
      const prihlaseni = await app.inject({ ...prihlasit, headers });
      expect(prihlaseni.statusCode).toBe(200);
      expect(prihlaseni.headers['set-cookie']).toMatch(/; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
      const relace = { ...headers, cookie: String(prihlaseni.headers['set-cookie']).split(';')[0] };
      expect((await app.inject({ url: '/api/uzivatele', headers: relace })).statusCode).toBe(403);
      expect((await app.inject({ url, headers: relace })).json().uzivatel.role).toBe('spravce');
      const konec = await app.inject({ method: 'POST', url: '/api/ucet/odhlasit', headers: relace });
      expect(konec.statusCode).toBe(204);
      expect(konec.headers['set-cookie']).toBe('hugo_relace=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0');
      expect((await app.inject({ url, headers: relace })).json().uzivatel).toBeNull();
    } finally {
      await app.close();
      pouzitUcty(undefined);
      rmSync(dirname(sluzba.soubor), { recursive: true, force: true });
    }
  });
});
