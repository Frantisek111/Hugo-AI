import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import YAML from 'yaml';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NASTAVENI_VZOR, ZARIZENI_VZOR } from '../paths.js';
import type { Link } from '../link/index.js';
import { YamlStorage } from '../storage/index.js';
import { revizeNastaveni } from '../storage/revizeNastaveni.js';
import { pouzitUcty } from '../ucty/pristup.js';
import type { SluzbaUctu } from '../ucty/sluzba.js';
import type { Uzivatel } from '../ucty/uloziste.js';
import type { ZaznamCinnosti } from '../../shared/ucty.js';
import { hlasRoutes } from './routes.js';

const id1 = 'hlasId1234567890';
const id2 = 'hlasId2234567890';
const audio = new Uint8Array([0xff, 0xfb, 0x90, 0x64]);
const aplikace: FastifyInstanceWithDir[] = [];

interface FastifyInstanceWithDir { app: ReturnType<typeof Fastify>; dir: string }

function fakeUser(role: Uzivatel['role'], id: string, oddeleni: string[]): Uzivatel {
  return {
    id, jmeno: role === 'spravce' ? 'Správce test' : 'Sestra test', osobni_cislo: id, role, oddeleni,
    aktivni: true, musi_zmenit_heslo: false, vytvoreno: '2026-11-01T00:00:00.000Z', posledni_prihlaseni: null,
    heslo_hash: 'not-used', pin_hash: null,
  };
}

async function server(fetch: typeof globalThis.fetch, now: () => number = Date.now) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-hlas-api-'));
  const paths = { settings: path.join(dir, 'nastaveni.yaml'), devices: path.join(dir, 'zarizeni.yaml') };
  const zaznamy: Omit<ZaznamCinnosti, 'cas'>[] = [];
  const store = new YamlStorage(paths, () => {}, { settings: NASTAVENI_VZOR, devices: ZARIZENI_VZOR });
  store.reload();
  store.patchSettings({ oddeleni: ['Odběry', 'EKG'], hlas_oddeleni: { 'Odběry': { voice_id: id1, rychlost: 1 } } });
  store.add({ nazev: 'Bruno', oddeleni: 'Odběry' });
  store.add({ nazev: 'Ťapka', oddeleni: 'EKG' });

  const admin = fakeUser('spravce', 'admin', []);
  const nurse = fakeUser('sestra', 'sestra', ['Odběry', 'EKG']);
  const sessions = new Map<string, { token: string; uzivatel: Uzivatel; relace: { id: string; zamceno: boolean } }>([
    ['admin-token', { token: 'admin-token', uzivatel: admin, relace: { id: 'admin-session', zamceno: false } }],
    ['nurse-token', { token: 'nurse-token', uzivatel: nurse, relace: { id: 'nurse-session', zamceno: false } }],
  ]);
  pouzitUcty({
    prihlaseny: (token?: string) => sessions.get(token ?? ''),
    relace: { aktivita: vi.fn() },
    zaznam: (z: Omit<ZaznamCinnosti, 'cas'>) => { zaznamy.push(z); },
  } as unknown as SluzbaUctu);

  const prikazy: [string, unknown][] = [];
  const online = new Set<string>();
  const link: Link = {
    pripravitVraceni: () => {},
    pripojeno: (id) => online.has(id),
    spojeni: () => undefined,
    prikaz: async (id, p) => { prikazy.push([id, p]); return online.has(id) ? { ok: true, zprava: '' } : { ok: false, zprava: 'Medvídek je odpojený.' }; },
    posliConfig: () => false,
    overToken: () => null,
  };

  const app = Fastify();
  await app.register(hlasRoutes, { store, link, dataDir: dir, apiKey: () => 'server-only-test-key', fetch, now });
  aplikace.push({ app, dir });
  return {
    app, dir, store, link, online, prikazy, zaznamy,
    spravce: { cookie: 'hugo_relace=admin-token' }, sestra: { cookie: 'hugo_relace=nurse-token' },
  };
}

afterEach(async () => {
  for (const { app, dir } of aplikace.splice(0)) {
    await app.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
  pouzitUcty(undefined);
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function fetchHlasy() {
  return vi.fn<typeof globalThis.fetch>().mockImplementation(async (input) => {
    if (String(input).endsWith('/voices')) {
      return new Response(JSON.stringify({ voices: [{ voice_id: id1, name: 'Sára', labels: { gender: 'female', age: 'young', accent: 'czech' }, preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/test/sara.mp3' }] }), {
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response(audio, { headers: { 'content-type': 'audio/mpeg' } });
  });
}

describe('hlasové API', () => {
  it('vrací bezpečný seznam jen správci; ID ukázky omezuje sestře na její oddělení', async () => {
    const fetch = fetchHlasy();
    const s = await server(fetch);

    const seznam = await s.app.inject({ method: 'GET', url: '/api/hlasy', headers: s.spravce });
    expect(seznam.statusCode).toBe(200);
    expect(seznam.json()).toEqual({ klic: true, hlasy: [{
      voice_id: id1, jmeno: 'Sára', pohlavi: 'female', vek: 'young', prizvuk: 'czech', popis: null, preview_url: 'https://storage.googleapis.com/eleven-public-prod/premade/voices/test/sara.mp3',
    }] });
    expect(seznam.body).not.toContain('server-only-test-key');
    expect((await s.app.inject({ method: 'GET', url: '/api/hlasy', headers: s.sestra })).statusCode).toBe(403);

    const sample = await s.app.inject({ method: 'GET', url: `/api/hlasy/${id1}/ukazka-cs`, headers: s.sestra });
    expect(sample.statusCode).toBe(200);
    expect(sample.headers['content-type']).toContain('audio/mpeg');
    expect(sample.rawPayload).toEqual(Buffer.from(audio));
    expect((await s.app.inject({ method: 'GET', url: `/api/hlasy/${id2}/ukazka-cs`, headers: s.sestra })).statusCode).toBe(403);
    expect(fetch).toHaveBeenCalledTimes(2); // seznam + jedno vytvoření MP3
  });

  it('ukládá ward default jen správci, audituje ho a po změně je nový hlas účinný', async () => {
    const s = await server(fetchHlasy());
    const url = '/api/nastaveni/hlas-oddeleni';
    const body = { oddeleni: 'Odběry', voice_id: id2, rychlost: 1.1 };
    expect((await s.app.inject({ method: 'PUT', url, headers: s.sestra, payload: body })).statusCode).toBe(403);

    const saved = await s.app.inject({ method: 'PUT', url, headers: s.spravce, payload: body });
    expect(saved.statusCode).toBe(200);
    expect(saved.json().hlas_oddeleni).toMatchObject({ 'Odběry': { voice_id: id2, rychlost: 1.1 } });
    expect(s.zaznamy.at(-1)).toMatchObject({ akce: 'hlas_zmenen', popis: 'Změněn výchozí hlas oddělení' });
    const nurseSample = await s.app.inject({ method: 'GET', url: `/api/hlasy/${id2}/ukazka-cs`, headers: s.sestra });
    expect(nurseSample.statusCode).toBe(200);
  });

  it('v provozu ověřuje celou mapu hlasů a zachová změnu jiného oddělení v YAML', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const s = await server(fetchHlasy());
    const ulozit = (revize?: object, oddeleni = 'Odběry') => s.app.inject({
      method: 'PUT', url: '/api/nastaveni/hlas-oddeleni', payload: { oddeleni, voice_id: id2, rychlost: 1.1 },
      headers: { ...s.spravce, ...(revize && { 'X-Hugo-Nastaveni': JSON.stringify(revize) }) },
    });
    const pred = revizeNastaveni(s.store.getSettings());
    const puvodni = { hlas_oddeleni: pred.hlas_oddeleni };
    const konflikt = { chyba: 'Nastavení se mezitím změnilo. Zkontrolujte aktuální hodnoty.' };
    for (const revize of [undefined, { oddeleni: pred.oddeleni }, { ...puvodni, oddeleni: pred.oddeleni }]) {
      const r = await ulozit(revize);
      expect(r.statusCode).toBe(409);
      expect(r.json()).toEqual(konflikt);
    }
    const zrusene = await ulozit(puvodni, 'SOUKROME');
    expect(zrusene.statusCode).toBe(409);
    expect(zrusene.json()).toEqual(konflikt);
    const cesta = path.join(s.dir, 'nastaveni.yaml');
    const obsah = YAML.parse(fs.readFileSync(cesta, 'utf8'));
    const ekg = { voice_id: id1, rychlost: 0.9 };
    obsah.hlas_oddeleni.EKG = ekg;
    const soubor = YAML.stringify(obsah);
    fs.writeFileSync(cesta, soubor);
    const stare = await ulozit(puvodni);
    expect(stare.statusCode).toBe(409);
    expect(stare.json()).toEqual(konflikt);
    expect(fs.readFileSync(cesta, 'utf8')).toBe(soubor);
    expect(s.zaznamy).toEqual([]);
    const { hlas_oddeleni } = revizeNastaveni(s.store.getSettings());
    const nove = await ulozit({ hlas_oddeleni });
    expect(nove.statusCode).toBe(200);
    expect(nove.json()).toEqual(s.store.getSettings());
    expect(nove.json().hlas_oddeleni).toEqual({ Odběry: { voice_id: id2, rychlost: 1.1 }, EKG: ekg });
    expect((await ulozit({ hlas_oddeleni }, 'EKG')).statusCode).toBe(409);
    expect(s.zaznamy).toHaveLength(1);
    expect(JSON.stringify(s.zaznamy)).not.toMatch(/Odběry|EKG|hlasId|[a-f0-9]{64}/);
  });

  it('hlásí chybějící hlas bez vrácení seznamu a omezuje zkoušku na medvídka na oddělení', async () => {
    const s = await server(fetchHlasy());
    const state = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/hlas-stav', headers: s.sestra });
    expect(state.statusCode).toBe(200);
    expect(state.json()).toEqual({ hlasChybi: false, hlasNazev: 'Sára' });
    expect(state.body).not.toContain(id1);
    expect(state.body).not.toContain('Jarek');

    s.store.patch('hugo-01', { hlas_vlastni: true, VOICE_ID: id2 });
    const missing = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/hlas-stav', headers: s.sestra });
    expect(missing.json()).toEqual({ hlasChybi: true, hlasNazev: null });
    expect(missing.body).not.toContain(id1);

    s.online.add('hugo-01');
    const test = await s.app.inject({ method: 'POST', url: '/api/zarizeni/hugo-01/zkusit-hlas', headers: s.sestra });
    expect(test.statusCode).toBe(200);
    expect(s.prikazy.at(-1)).toEqual(['hugo-01', { prikaz: 'rict', text: 'Ahoj, tohle je můj nový hlas.', hlas: 'hugo' }]);
    expect(s.zaznamy.at(-1)).toMatchObject({ akce: 'hlas_zkouska', zarizeni: 'hugo-01' });
    const odpojeny = await s.app.inject({ method: 'POST', url: '/api/zarizeni/hugo-02/zkusit-hlas', headers: s.sestra });
    expect([odpojeny.statusCode, odpojeny.json().chyba]).toEqual([409, 'Medvídek je odpojený.']);
  });

  it('nepřehraje zkoušku hlasu jiné návštěvě ani při čekání na potvrzení smazání', async () => {
    const s = await server(fetchHlasy());
    s.online.add('hugo-01');
    const zkusit = (navsteva: string | null) => s.app.inject({
      method: 'POST', url: '/api/zarizeni/hugo-01/zkusit-hlas', headers: s.sestra, payload: { navsteva },
    });
    expect((await zkusit('46c2e0ae-1e1e-4e78-b6f8-07a9420f4be5')).statusCode).toBe(409);
    s.link.spojeni = () => ({ pripojeno: true, stav: 'klid', nepotvrzeno: 'vratit' } as ReturnType<Link['spojeni']>);
    expect((await zkusit(null)).statusCode).toBe(409);
    expect(s.prikazy).toEqual([]);
  });

  it('dává zkoušce na konkrétním medvídkovi pětisekundový cooldown a hlas-stav omezuje podle IP', async () => {
    let ted = 1_000;
    const s = await server(fetchHlasy(), () => ted);
    s.online.add('hugo-01');
    const url = '/api/zarizeni/hugo-01/zkusit-hlas';
    expect((await s.app.inject({ method: 'POST', url, headers: s.sestra })).statusCode).toBe(200);
    const omezeno = await s.app.inject({ method: 'POST', url, headers: s.sestra });
    expect(omezeno.statusCode).toBe(429);
    expect(omezeno.headers['retry-after']).toBe('5');
    ted += 5_000;
    expect((await s.app.inject({ method: 'POST', url, headers: s.sestra })).statusCode).toBe(200);

    const stavUrl = '/api/zarizeni/hugo-01/hlas-stav';
    for (let i = 0; i < 60; i++) expect((await s.app.inject({ method: 'GET', url: stavUrl, headers: s.sestra })).statusCode).toBe(200);
    const stavOmezen = await s.app.inject({ method: 'GET', url: stavUrl, headers: s.sestra });
    expect(stavOmezen.statusCode).toBe(429);
    expect(stavOmezen.headers['retry-after']).toBe('60');
  });

  it('u legacy neplatného oddělení ukáže varování, i když je medvídek nakonfigurovaný na globální výchozí hlas', async () => {
    const s = await server(fetchHlasy());
    const settingsPath = path.join(s.dir, 'nastaveni.yaml');
    const settings = YAML.parse(fs.readFileSync(settingsPath, 'utf8')) as Record<string, any>;
    settings.hlas_oddeleni['Odběry'].voice_id = 'legacy-invalid-id';
    fs.writeFileSync(settingsPath, YAML.stringify(settings));
    s.store.reload();

    const status = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/hlas-stav', headers: s.sestra });
    expect(status.statusCode).toBe(200);
    expect(status.json()).toEqual({ hlasChybi: true, hlasNazev: null });
    expect(status.body).not.toContain('legacy-invalid-id');

    settings.hlas_oddeleni['Odběry'].voice_id = '';
    fs.writeFileSync(settingsPath, YAML.stringify(settings));
    s.store.reload();
    const chybiId = await s.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/hlas-stav', headers: s.sestra });
    expect(chybiId.json()).toEqual({ hlasChybi: true, hlasNazev: null });
  });

  it('nevrací upstream chybu ani klíč v JSON odpovědi', async () => {
    const key = 'server-only-test-key';
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValue(new Error(`failed request ${key}`));
    const s = await server(fetch);
    const response = await s.app.inject({ method: 'GET', url: '/api/hlasy', headers: s.spravce });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain(key);
    expect(response.body).not.toContain('failed request');
  });

  it('zamítá neplatný voice ID ještě před voláním ElevenLabs', async () => {
    const fetch = fetchHlasy();
    const s = await server(fetch);
    const response = await s.app.inject({ method: 'GET', url: '/api/hlasy/short/ukazka-cs', headers: s.spravce });
    expect(response.statusCode).toBe(400);
    expect(fetch).not.toHaveBeenCalled();
  });
});
