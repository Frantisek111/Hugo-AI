import { rmSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { testovaciFaze2 } from './events/testovaci-jadro.js';
import { bezpecnaUrl, nactiIrisConfig } from './iris/config.js';
import { vytvoritIris } from './iris/index.js';
import { adresaRodicu, demoPovoleno, jenMistniBrana, povolenaOta, proSluzby } from './podminky.js';
import * as secrets from './secrets.js';
import { Uceni } from './uceni/index.js';
import { testovaciUcty } from './ucty/testovaci.js';

it('aktualizaci firmwaru nepovolí ukázka, LAN ani jiná hodnota než přesná jednička', () => {
  expect(povolenaOta({ HUGO_BEAR_LAN: '1', HUGO_DEMO: '1' })).toBe(false);
  expect(povolenaOta({ HUGO_OTA: '0' })).toBe(false);
  expect(povolenaOta({ HUGO_OTA: '1' })).toBe(true);
  expect(() => povolenaOta({ HUGO_OTA: 'ano' })).toThrow(/HUGO_OTA/);
});

const produkce = () => vi.stubEnv('NODE_ENV', 'production');
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const tunel = {
  RODIC_URL: 'https://rodice.example/',
  RELAY_URL: 'wss://rodice.example/tunel',
  RELAY_TOKEN: 'x'.repeat(48),
};
const spojeni = {
  IRIS_ENABLED: '1', IRIS_ODDELENI: 'Odběry', IRIS_USER: 'uzivatel', IRIS_PASS: 'zkusebni-heslo',
  IRIS_FHIR_URL: 'https://fhir.example/r4', IRIS_SQL_HOST: '127.0.0.1',
};

describe('provoz bez předávání dat mimo počítač', () => {
  it('neotevře bránu do sítě ani nepoužije klíče z předchozí ukázky', () => {
    produkce();
    const env = { ANTHROPIC_API_KEY: 'k', ELEVENLABS_API_KEY: 'v', SONIOX_API_KEY: 's', NTFY_TOPIC: 't', HUGO_DEMO: '1' };
    expect(jenMistniBrana({})).toBe(true);
    expect(jenMistniBrana({ HUGO_BEAR_LAN: '1' })).toBe(false);
    expect(jenMistniBrana({ HUGO_BEAR_LAN: '1', HUGO_LOCAL_ONLY: '1' })).toBe(true);
    expect(adresaRodicu({})).toBe('');
    expect(demoPovoleno(env)).toBe(false);
    expect(proSluzby(env)).toMatchObject({ ANTHROPIC_API_KEY: '', ELEVENLABS_API_KEY: '', SONIOX_API_KEY: '', NTFY_TOPIC: '' });
    expect(proSluzby({ ...env, HUGO_AI_ALLOWED: '1' })).toMatchObject({ ANTHROPIC_API_KEY: 'k', NTFY_TOPIC: '' });
    expect(proSluzby({ ...env, HUGO_NTFY: '1' })).toMatchObject({ ANTHROPIC_API_KEY: '', NTFY_TOPIC: 't' });
  });

  it('vystaví jen čistou adresu HTTPS propojenou přes WSS', () => {
    produkce();
    expect(adresaRodicu(tunel)).toBe('https://rodice.example');
    for (const zmena of [
      { RELAY_TOKEN: '' }, { RELAY_TOKEN: 'kratky' }, { RELAY_URL: '' }, { RELAY_URL: 'ws://rodice.example' },
      { RELAY_URL: 'wss://rodice.example/tunel?x' }, { RELAY_URL: 'wss://rodice.example/dalsi' },
      { RODIC_URL: 'http://rodice.example' }, { RODIC_URL: 'https://localhost' },
      { RODIC_URL: 'https://jmeno:heslo@rodice.example' }, { RODIC_URL: 'https://rodice.example/api' },
    ]) expect(() => adresaRodicu({ ...tunel, ...zmena })).toThrow('RODIC_URL');
  });

  it('chrání přístup k IRIS a maskuje parametry v zobrazené adrese', () => {
    produkce();
    expect(nactiIrisConfig({}).zapnuto).toBe(false);
    expect(nactiIrisConfig(spojeni)).toMatchObject({ zapnuto: true, demo: false, oddeleni: 'Odběry' });
    expect(bezpecnaUrl('https://user:pass@fhir.example/r4?q=test#text')).toBe('https://fhir.example/r4');
    for (const zmena of [
      { IRIS_USER: '_SYSTEM' }, { IRIS_PASS: 'SYS' }, { IRIS_USER: '' }, { IRIS_PASS: '' }, { IRIS_ODDELENI: '' },
      { IRIS_FHIR_URL: 'http://firma.example/r4' }, { IRIS_FHIR_URL: 'https://a:b@firma.example/r4' },
      { IRIS_FHIR_URL: '' }, { IRIS_FHIR_URL: 'https://firma.example/r4?' }, { IRIS_FHIR_URL: 'https:nespravne' },
      { IRIS_ENABLED: 'možná' }, { IRIS_USER: 'uzivatel:heslo' },
    ]) expect(() => nactiIrisConfig({ ...spojeni, ...zmena })).toThrow('IRIS_');
  });

  it('umožní ukázku jen při výslovném nastavení pro místní zkušební databázi', () => {
    const mistni = { HUGO_DEMO: '1', IRIS_ENABLED: '1' };
    expect(demoPovoleno({})).toBe(false);
    expect(nactiIrisConfig(mistni).demo).toBe(true);
    expect(() => nactiIrisConfig({ ...mistni, IRIS_SQL_PORT: 'neplatný' })).toThrow('IRIS_SQL_PORT');
    expect(nactiIrisConfig({ ...spojeni, IRIS_SQL_HOST: 'firma.example', IRIS_SQL_PORT: 'neplatný' }).demo).toBe(false);
    expect(nactiIrisConfig({ ...spojeni, HUGO_DEMO: '1' }).demo).toBe(false);
    produkce();
    expect(() => nactiIrisConfig(mistni)).toThrow('IRIS_USER');
  });

  it('nepřijme naplnění ukázky ani od správce a odmítne cizí oddělení před čtením dat', async () => {
    produkce();
    vi.spyOn(secrets, 'readSecrets').mockReturnValue({ ...spojeni, HUGO_DEMO: '1' });
    const t = testovaciFaze2();
    const u = testovaciUcty();
    const spravce = u.hlavicky();
    const cizi = u.hlavicky('sestra', ['EKG']);
    const iris = vytvoritIris({
      dataDir: t.dir, kniha: t.f2.navstevy, upozorneni: () => [], zarizeni: t.jadro.getDevice, onChange: t.jadro.onChange,
    });
    const uceni = new Uceni({
      dataDir: t.dir, aktivni: () => undefined, aktivniVsechny: () => ({}), prepis: () => [], upozorneni: () => [],
      idZarizeni: () => [], spojeni: () => undefined, posliConfig: () => false, apiKey: () => '',
    });
    const app = Fastify();
    try {
      await app.register(iris.routes);
      await app.register(uceni.routes());
      for (const url of ['/api/iris/seed', '/api/uceni/demo']) {
        const res = await app.inject({ method: 'POST', url, headers: spravce });
        expect(res.statusCode).toBe(403);
        expect(res.json().chyba).toContain('Ukázková data');
      }
      for (const url of ['/api/iris/stav', '/api/uceni']) {
        const res = await app.inject({ url, headers: spravce });
        expect(res.json().demo).toBe(false);
      }
      expect((await app.inject({ url: '/api/iris/pacienti', headers: cizi })).statusCode).toBe(403);
      expect((await app.inject({ url: '/api/iris/pacienti/jedna/historie', headers: cizi })).statusCode).toBe(403);
      expect((await app.inject({ url: '/api/iris/pacienti' })).statusCode).toBe(401);
      expect(uceni.stavUceni().hodnoceni.celkem).toBe(0);
      expect(secrets.secretKeys(t.nastaveni)).not.toContain('STAFF_PIN');
      expect(secrets.secretKeys(t.nastaveni)).not.toContain('TECH_PIN');
    } finally {
      iris.zastavit();
      await app.close();
      for (const dir of [t.dir, path.dirname(u.soubor)]) rmSync(dir, { recursive: true, force: true });
    }
  });
});
