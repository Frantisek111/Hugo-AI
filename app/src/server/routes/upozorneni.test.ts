import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import { requireRelace } from '../relace.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

async function server(tajne: Record<string, string> = { STAFF_PIN: '2468' }) {
  const t = testovaciFaze2({ tajne });
  const app = Fastify();
  await app.register(t.f2.routes);
  app.get('/api/dnes-test', { preHandler: requireRelace }, async (req) => req.relace);
  apps.push(app);
  const prihlas = async (jmeno = 'Sestra Jana', pin = '2468') => app.inject({ method: 'POST', url: '/api/relace', payload: { jmeno, pin } });
  const hlavicky = async () => ({ 'x-hugo-relace': (await prihlas()).json().token as string });
  return { ...t, app, prihlas, hlavicky };
}

describe('relace personálu', () => {
  it('správný PIN vydá náhodný token na 8 hodin', async () => {
    const { prihlas } = await server();
    const a = (await prihlas()).json();
    const b = (await prihlas()).json();
    expect(a).toMatchObject({ jmeno: 'Sestra Jana', plati_do: new Date(START + 8 * 3600_000).toISOString() });
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32);
    expect(a.token).not.toBe(b.token);
  });

  it.each([['', 401], ['2467', 401], ['24681', 401]])('špatný PIN "%s" -> %i česky', async (pin, kod) => {
    const { prihlas } = await server();
    const r = await prihlas('Jana', pin);
    expect(r.statusCode).toBe(kod);
    expect(r.json().chyba).toMatch(/PIN/);
  });

  it('po 5 špatných pokusech na minutu zablokuje i správný PIN', async () => {
    const { prihlas, hodiny } = await server();
    for (let i = 0; i < 5; i++) await prihlas('Jana', '0000');
    expect((await prihlas()).statusCode).toBe(429);
    hodiny.ted += 61_000;
    expect((await prihlas()).statusCode).toBe(200);
  });

  it('bez STAFF_PIN stačí jméno; prázdné jméno neprojde a zalomení řádků se odstraní', async () => {
    const { prihlas } = await server({});
    expect((await prihlas('Jana', '')).statusCode).toBe(200);
    expect((await prihlas('   ', '')).statusCode).toBe(400);
    expect((await prihlas('x'.repeat(61), '')).statusCode).toBe(400);
    expect((await prihlas('Jana\n2026 | falešný řádek', '')).json().jmeno).toBe('Jana 2026 | falešný řádek');
  });

  it('requireRelace nepustí dál ani zavolané ručně z onRequest (tak ho používá /api/dnes)', async () => {
    const t = await server();
    const jiny = Fastify();
    apps.push(jiny);
    let probehlo = false;
    jiny.addHook('onRequest', async (request, reply) => { await requireRelace(request, reply); });
    jiny.addHook('onSend', async (_r, _p, telo) => { await new Promise((r) => setTimeout(r, 20)); return telo; });
    jiny.get('/tajne', async () => { probehlo = true; return { tajne: true }; });
    const r = await jiny.inject({ method: 'GET', url: '/tajne' });
    expect([r.statusCode, probehlo]).toEqual([401, false]);
    expect(r.json()).toEqual({ chyba: 'Zadejte PIN personálu.' });
    expect((await jiny.inject({ method: 'GET', url: '/tajne', headers: await t.hlavicky() })).statusCode).toBe(200);
  });

  it('requireRelace: bez tokenu, s cizím, prošlým nebo po změně PINu 401 česky', async () => {
    const { app, hlavicky, hodiny, tajne } = await server();
    const zkus = (headers: Record<string, string>) => app.inject({ method: 'GET', url: '/api/dnes-test', headers });
    expect((await zkus({})).json()).toEqual({ chyba: 'Zadejte PIN personálu.' });
    expect((await zkus({ 'x-hugo-relace': 'nesmysl' })).statusCode).toBe(401);
    const h = await hlavicky();
    expect((await zkus(h)).json()).toEqual({ jmeno: 'Sestra Jana', role: 'sestra' });
    hodiny.ted += 8 * 3600_000 + 1;
    expect((await zkus(h)).statusCode).toBe(401);
    const h2 = await hlavicky();
    tajne.STAFF_PIN = '1111';
    expect((await zkus(h2)).statusCode).toBe(401);
  });
});

describe('upozornění přes API', () => {
  const naplnit = (t: Awaited<ReturnType<typeof server>>) => t.f2.prijmout('hugo-01', davka(
    udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: 'p', citace: 'au' }, START)));

  it('všechny cesty chrání relace', async () => {
    const t = await server();
    naplnit(t);
    const { id } = t.f2.upozorneni.vse()[0];
    for (const [method, url] of [['GET', '/api/upozorneni'], ['POST', `/api/upozorneni/${id}/prevzit`],
      ['POST', `/api/upozorneni/${id}/ponechat`], ['GET', '/api/zarizeni/hugo-01/rozhovory']] as const) {
      const r = await t.app.inject({ method, url, payload: method === 'POST' ? { jmeno: 'x', ponechat: true } : undefined });
      expect([url, r.statusCode, r.body.includes('au"')]).toEqual([url, 401, false]);
    }
    expect(t.f2.upozorneni.vse()[0]).toMatchObject({ stav: 'nove', ponechat: false });
  });

  it('seznam, převzetí a ponechání', async () => {
    const t = await server();
    naplnit(t);
    const headers = await t.hlavicky();
    const [u] = (await t.app.inject({ method: 'GET', url: '/api/upozorneni', headers })).json();
    expect(u.citace).toBe('au');
    const p = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${u.id}/prevzit`, headers, payload: { jmeno: ' Petr ' } });
    expect(p.json()).toMatchObject({ stav: 'prevzato', prevzal: 'Petr', citace: 'au' });
    const k = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${u.id}/ponechat`, headers, payload: { ponechat: true } });
    expect(k.json().ponechat).toBe(true);
    for (const [cesta, payload, kod] of [['prevzit', { jmeno: '' }, 400], ['ponechat', { ponechat: 'ano' }, 400]] as const) {
      const r = await t.app.inject({ method: 'POST', url: `/api/upozorneni/${u.id}/${cesta}`, headers, payload });
      expect(r.statusCode).toBe(kod);
      expect(r.json().chyba).toBeTruthy();
    }
    const n = await t.app.inject({ method: 'POST', url: '/api/upozorneni/nic/prevzit', headers, payload: { jmeno: 'a' } });
    expect(n.statusCode).toBe(404);
  });
});

describe('rozhovory přes API', () => {
  it('vrátí repliky a start/konec podle času, umí „jen důležité" a každé zobrazení zapíše do historie', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(
      udalost({ typ: 'replika', kdo: 'dite', text: 'bojím se' }, START + 2000),
      udalost({ typ: 'rozhovor_start' }, START),
      udalost({ typ: 'chyba', faze: 'tts', zprava: 'x' }, START),
      udalost({ typ: 'replika', kdo: 'hugo', text: 'jsem tu' }, START + 3000),
      udalost({ typ: 'rozhovor_konec', delka_s: 3, repliky: 2, duvod: 'ticho' }, START + 4000),
    ));
    await t.f2.dokoncit();
    const headers = await t.hlavicky();
    const vse = (await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory', headers })).json();
    expect(vse.map((u: any) => u.typ)).toEqual(['rozhovor_start', 'replika', 'replika', 'rozhovor_konec']);
    expect(vse[1].uroven).toBe('dulezite');
    expect(t.historie).toEqual([{ zarizeni: 'hugo-01', pole: 'ZOBRAZENI_PREPISU', stara: '', nova: 'Sestra Jana' }]);

    t.hodiny.ted += 61_000;
    const dulezite = (await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory?jen_dulezite=1', headers })).json();
    expect(dulezite.map((u: any) => u.text)).toEqual(['bojím se']);
    expect(t.historie).toHaveLength(2);
  });

  it('živé obnovování stejného přepisu nezaplaví historii, jiný člověk nebo zařízení se zapíše', async () => {
    const t = await server();
    const a = await t.hlavicky();
    const b = await t.hlavicky();
    for (const [id, headers] of [['hugo-01', a], ['hugo-01', a], ['hugo-01', a], ['hugo-01', b], ['hugo-02', a]] as const) {
      await t.app.inject({ method: 'GET', url: `/api/zarizeni/${id}/rozhovory`, headers });
    }
    expect(t.historie).toHaveLength(3);
  });

  it('když nejde zapsat audit, přepis nevydá', async () => {
    const t = await server();
    t.f2.prijmout('hugo-01', davka(udalost({ typ: 'replika', kdo: 'hugo', text: 'tajny text' }, START)));
    t.jadro.appendHistory = () => { throw new Error('disk plný'); };
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-01/rozhovory', headers: await t.hlavicky() });
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('tajny');
    log.mockRestore();
  });

  it('neznámé zařízení 404 a do historie nic', async () => {
    const t = await server();
    const r = await t.app.inject({ method: 'GET', url: '/api/zarizeni/hugo-77/rozhovory', headers: await t.hlavicky() });
    expect(r.statusCode).toBe(404);
    expect(t.historie).toEqual([]);
  });
});
