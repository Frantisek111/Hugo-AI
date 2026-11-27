import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { FirmwareConfig } from '../shared/schema.js';
import { ZivaKonfigurace } from '../shared/udalosti.js';
import { vytvorBranu } from './brana.js';
import { davka, START, testovaciFaze2, udalost } from './events/testovaci-jadro.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

function brana(volby: Parameters<typeof testovaciFaze2>[0] = {}) {
  const t = testovaciFaze2(volby);
  const app = vytvorBranu({ jadro: t.jadro, f2: t.f2 });
  apps.push(app);
  return { ...t, app };
}
const OK = { 'x-hugo-token': 'token-medvidka-123' };
const url = (id: string, co: string) => `/api/zarizeni/${id}/${co}`;
const jedna = () => davka(udalost({ typ: 'replika', kdo: 'hugo', text: 'ahoj' }, START));

describe('brána pro medvídky', () => {
  it('bez DEVICE_TOKEN v .env je vypnutá (503)', async () => {
    const { app } = brana({ tajne: { DEVICE_TOKEN: '' } });
    for (const [method, co] of [['POST', 'udalosti'], ['GET', 'nastaveni-zive'], ['GET', 'config']] as const) {
      const r = await app.inject({ method, url: url('hugo-01', co), headers: OK, payload: method === 'POST' ? jedna() : undefined });
      expect(r.statusCode).toBe(503);
      expect(r.json().chyba).toMatch(/DEVICE_TOKEN/);
    }
  });

  it.each([{}, { 'x-hugo-token': '' }, { 'x-hugo-token': 'spatny' }, { 'x-hugo-token': 'token-medvidka-12' }, { 'x-hugo-token': 'token-medvidka-1234' }])(
    'bez správného tokenu 401 a nic neuloží: %o', async (headers) => {
      const { app, f2 } = brana();
      const r = await app.inject({ method: 'POST', url: url('hugo-01', 'udalosti'), headers: headers as Record<string, string>, payload: jedna() });
      expect(r.statusCode).toBe(401);
      expect(f2.prepisy.nacti('hugo-01')).toEqual([]);
    });

  it('neplatný token neprozradí, jestli zařízení existuje', async () => {
    const { app } = brana();
    expect((await app.inject({ method: 'GET', url: url('hugo-99', 'config') })).statusCode).toBe(401);
  });

  it.each(['hugo-99', '..%2F..%2Fetc', 'HUGO', 'constructor'])('neznámé id 404: %s', async (id) => {
    const { app } = brana();
    const r = await app.inject({ method: 'POST', url: url(id, 'udalosti'), headers: OK, payload: jedna() });
    expect(r.statusCode).toBe(404);
  });

  it('přijme dávku a odpoví { ok, prijato }; duplicita je taky 200', async () => {
    const { app, f2 } = brana();
    const telo = jedna();
    const r1 = await app.inject({ method: 'POST', url: url('hugo-01', 'udalosti'), headers: OK, payload: telo });
    expect([r1.statusCode, r1.json()]).toEqual([200, { ok: true, prijato: 1 }]);
    const r2 = await app.inject({ method: 'POST', url: url('hugo-01', 'udalosti'), headers: OK, payload: telo });
    expect([r2.statusCode, r2.json()]).toEqual([200, { ok: true, prijato: 0 }]);
    expect(f2.prepisy.nacti('hugo-01')).toHaveLength(1);
  });

  it('neplatná dávka 400, rozbitý JSON 400 bez ozvěny obsahu, přes 256 kB 413', async () => {
    const { app } = brana();
    const post = (payload: string) => app.inject({ method: 'POST', url: url('hugo-01', 'udalosti'), headers: { ...OK, 'content-type': 'application/json' }, payload });
    expect((await post('{}')).statusCode).toBe(400);
    const rozbity = await post('{"tajna veta ditete');
    expect(rozbity.statusCode).toBe(400);
    expect(rozbity.body).not.toContain('tajna');
    expect((await post(JSON.stringify({ x: 'a'.repeat(300 * 1024) }))).statusCode).toBe(413);
  });

  it('chyba při ukládání vrátí 500 (medvídek to zkusí znovu) bez podrobností', async () => {
    const { app, f2 } = brana();
    vi.spyOn(f2, 'prijmout').mockImplementation(() => { throw new Error('ENOSPC C:\\tajna\\cesta'); });
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await app.inject({ method: 'POST', url: url('hugo-01', 'udalosti'), headers: OK, payload: jedna() });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('tajna');
    log.mockRestore();
  });

  it('nastaveni-zive vrátí jen živá pole a nove_dite_seq', async () => {
    const { app, f2 } = brana();
    await f2.hooks.noveDite('hugo-01');
    const r = await app.inject({ method: 'GET', url: url('hugo-01', 'nastaveni-zive'), headers: OK });
    expect(r.statusCode).toBe(200);
    expect(ZivaKonfigurace.strict().parse(r.json())).toMatchObject({ CHILD_NAME: 'Ema', nove_dite_seq: 1 });
  });

  it('config vrátí jen pole firmwaru', async () => {
    const { app } = brana();
    const r = await app.inject({ method: 'GET', url: url('hugo-01', 'config'), headers: OK });
    expect(FirmwareConfig.strict().parse(r.json()).DEFAULT_VOLUME).toBe(75);
  });

  it('jiné cesty brána nemá', async () => {
    const { app } = brana();
    for (const u of ['/api/stav', '/api/upozorneni', '/api/tajne', '/api/zarizeni/hugo-01/config.h', '/api/zarizeni/hugo-01/rozhovory', '/']) {
      expect((await app.inject({ method: 'GET', url: u, headers: OK })).statusCode).toBe(404);
    }
    expect((await app.inject({ method: 'POST', url: '/api/relace', headers: OK, payload: { jmeno: 'x', pin: '' } })).statusCode).toBe(404);
  });
});
