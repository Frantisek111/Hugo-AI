import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { vytvorBranu } from './brana.js';

const apps: FastifyInstance[] = [];
afterEach(async () => { await Promise.all(apps.splice(0).map((a) => a.close())); });

function brana(pluginy: Parameters<typeof vytvorBranu>[0]['pluginy'] = []) {
  const app = vytvorBranu({ naSpojeni: (ws) => ws.close(), pluginy });
  apps.push(app);
  return app;
}

// WebSocket a ochrany spojení zkouší link/spojeni.test.ts
describe('brána pro medvídky (HTTP část)', () => {
  it('nic z aplikace nemá, ani staré cesty z fáze 2', async () => {
    const app = brana();
    for (const [method, url] of [['GET', '/'], ['GET', '/api/stav'], ['GET', '/api/tajne'], ['POST', '/api/relace'], ['POST', '/api/parovani'],
      ['POST', '/api/zarizeni/hugo-01/udalosti'], ['GET', '/api/zarizeni/hugo-01/config'], ['GET', '/api/zarizeni/hugo-01/nastaveni-zive'],
      ['GET', '/ws/zarizeni']] as const) {
      expect((await app.inject({ method, url })).statusCode).toBe(404);
    }
  });

  it('přidané cesty (OTA) obsluhuje a jejich chyby neprozradí podrobnosti', async () => {
    const app = brana([async (a) => {
      a.get('/ota/:soubor', async (r) => (r.params as { soubor: string }).soubor);
      a.get('/ota-chyba', async () => { throw new Error('C:\\tajna\\cesta'); });
    }]);
    expect((await app.inject({ method: 'GET', url: '/ota/hugo.bin' })).body).toBe('hugo.bin');
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const r = await app.inject({ method: 'GET', url: '/ota-chyba' });
    expect([r.statusCode, r.body.includes('tajna')]).toEqual([500, false]);
    log.mockRestore();
  });
});
