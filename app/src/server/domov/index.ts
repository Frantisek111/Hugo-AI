/**
 * HUGO DOMŮ: cesty pro rodiče (brána 3001 / relay, Bearer token) a pro sestru (místní API, Záznam činností).
 * Kontrakt: shared/domov.ts. Logy bez jmen, PINů a tokenů.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { ZAPUJCKA_VYCHOZI_DNI } from '../../shared/domov.js';
import { sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { requireUzivatel, zaznamenatCinnost } from '../ucty/pristup.js';
import { ChybaDomova, SluzbaDomova, type ZavislostiDomova } from './sluzba.js';

const Aktivace = z.object({ kod: z.string().max(20), pin: z.string().max(12) }).strict();
const Prihlaseni = z.object({ ucet: z.string().max(64), pin: z.string().max(12) }).strict();
const Nastaveni = z.object({
  hlasitost: z.number().min(0).max(100).optional(),
  jas: z.number().min(0).max(100).optional(),
  hlas: z.string().max(40).optional(),
  jazyk: z.enum(['cs', 'uk', 'en', 'sk']).optional(),
}).strict();
const Precteno = z.object({ id: z.string().max(64).optional() }).strict();
const NovyUcet = z.object({
  jmeno: z.string().trim().min(1, 'Zadejte jméno rodiče.').max(60),
  dite: z.string().trim().min(1, 'Zadejte jméno dítěte.').max(40),
}).strict();
const Pujcit = z.object({ ucet: z.string().min(1).max(64), do: z.string().max(40).optional() }).strict();

/** cesty rodiče pod /api/rodic/, které obsluhuje tenhle modul (ostatní patří návštěvám, rodic/index.ts) */
export const CESTY_DOMOV: readonly [string, string][] = [
  ['POST', '/api/rodic/aktivovat'], ['POST', '/api/rodic/prihlasit'], ['GET', '/api/rodic/ja'],
  ['GET', '/api/rodic/medvidek'], ['GET', '/api/rodic/medvidek/nastaveni'], ['PUT', '/api/rodic/medvidek/nastaveni'],
  ['POST', '/api/rodic/medvidek/najit'], ['GET', '/api/rodic/upozorneni'], ['POST', '/api/rodic/upozorneni/precteno'],
];
export const jeCestaDomov = (metoda: string, cesta: string) => CESTY_DOMOV.some(([m, c]) => m === metoda && c === cesta);

export function vytvoritDomov(d: ZavislostiDomova) {
  const sluzba = new SluzbaDomova(d);

  async function http(req: { metoda: string; cesta: string; autorizace?: string; ip: string; telo?: unknown }): Promise<{ status: number; telo: unknown }> {
    try {
      const token = /^Bearer\s+(\S+)$/i.exec(req.autorizace ?? '')?.[1];
      const { metoda, cesta, telo } = req;
      if (metoda === 'POST' && cesta === '/api/rodic/aktivovat') {
        const b = validBody(Aktivace, telo);
        return { status: 200, telo: await sluzba.aktivovat(b.kod, b.pin, req.ip) };
      }
      if (metoda === 'POST' && cesta === '/api/rodic/prihlasit') {
        const b = validBody(Prihlaseni, telo);
        return { status: 200, telo: await sluzba.prihlasit(b.ucet, b.pin) };
      }
      const id = sluzba.overit(token);
      if (metoda === 'GET' && cesta === '/api/rodic/ja') return { status: 200, telo: sluzba.ja(id) };
      if (metoda === 'GET' && cesta === '/api/rodic/medvidek') return { status: 200, telo: sluzba.medvidek(id) ?? { zapujcka: null } };
      if (metoda === 'GET' && cesta === '/api/rodic/medvidek/nastaveni') return { status: 200, telo: sluzba.nastaveni(id) };
      if (metoda === 'PUT' && cesta === '/api/rodic/medvidek/nastaveni') return { status: 200, telo: sluzba.zmenitNastaveni(id, validBody(Nastaveni, telo)) };
      if (metoda === 'POST' && cesta === '/api/rodic/medvidek/najit') return { status: 200, telo: await sluzba.najit(id) };
      if (metoda === 'GET' && cesta === '/api/rodic/upozorneni') return { status: 200, telo: sluzba.schranka(id) };
      if (metoda === 'POST' && cesta === '/api/rodic/upozorneni/precteno') {
        sluzba.precteno(id, validBody(Precteno, telo ?? {}).id);
        return { status: 200, telo: { ok: true } };
      }
      return { status: 404, telo: { chyba: 'Neznámá cesta.' } };
    } catch (e) {
      if (e instanceof ChybaDomova) return { status: e.status, telo: { chyba: e.message } };
      if (e instanceof StorageError) return { status: e.statusCode, telo: { chyba: e.message } };
      return { status: 500, telo: { chyba: 'Chyba serveru.' } };
    }
  }

  /** WS: ověří token a pošle stav + události; vrací null, když token domovu nepatří */
  function wsOtevrit(token: string, posli: (data: unknown) => void, zavri: (duvod?: string) => void): { zavrit(): void } | null {
    let id: string;
    try { id = sluzba.overit(token); } catch { return null; }
    const odhlasit = sluzba.odebirat(id, (u) => {
      try { sluzba.overit(token); } catch { zavri('přístup vypršel'); return; }
      posli(u);
    });
    const ping = setInterval(() => posli({ typ: 'ping', ts: Math.floor(Date.now() / 1000) }), 20_000);
    return { zavrit: () => { clearInterval(ping); odhlasit(); } };
  }

  function naWebSocket(ws: WebSocket, token: string): boolean {
    const spojeni = wsOtevrit(token, (data) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
    }, (duvod) => ws.close(4001, (duvod ?? '').slice(0, 60)));
    if (!spojeni) return false;
    ws.on('close', () => spojeni.zavrit());
    ws.on('message', () => { /* rodič nic neposílá */ });
    return true;
  }

  /** HTTP na bráně 3001 */
  const branaRoutes: FastifyPluginAsync = async (app) => {
    const odpovedet = async (request: FastifyRequest, reply: FastifyReply) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('Access-Control-Allow-Origin', '*');
      const r = await http({ metoda: request.method, cesta: request.url.split('?')[0], autorizace: request.headers.authorization, ip: request.ip, telo: request.body });
      return reply.code(r.status).send(r.telo);
    };
    for (const [m, c] of CESTY_DOMOV) app.route({ method: m as 'GET' | 'POST' | 'PUT', url: c, handler: odpovedet });
  };

  /** místní API pro sestru a správce */
  const sestraRoutes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof ChybaDomova) return reply.code(error.status).send({ chyba: error.message });
      return sendApiError(error, reply);
    });
    app.addHook('onRequest', async (request, reply) => {
      if (!request.url.startsWith('/api/domov') && !/^\/api\/zarizeni\/[^/]+\/domov/.test(request.url)) return;
      reply.header('Cache-Control', 'no-store');
      return requireUzivatel(request, reply);
    });
    app.get('/api/domov/ucty', async () => sluzba.seznam());
    app.post('/api/domov/ucty', async (request) => {
      const u = sluzba.vytvorit(validBody(NovyUcet, request.body));
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče vytvořen' });
      return u;
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/aktivace', async (request) => {
      const a = sluzba.aktivace(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Aktivační kód pro telefon rodiče (72 h)' });
      return a;
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/odhlasit', async (request) => {
      sluzba.odhlasit(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Telefon rodiče odhlášen' });
      return { ok: true };
    });
    app.delete<{ Params: { id: string } }>('/api/domov/ucty/:id', async (request) => {
      sluzba.smazat(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče smazán' });
      return { ok: true };
    });
    app.get('/api/domov/zapujcky', async () => sluzba.zapujcky());
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov', async (request) => {
      const b = validBody(Pujcit, request.body);
      const doKdy = b.do ?? new Date(Date.now() + ZAPUJCKA_VYCHOZI_DNI * 86_400_000).toISOString();
      const z = sluzba.pujcit(request.params.id, b.ucet, doKdy);
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: `Půjčen domů do ${z.do.slice(0, 10)}` });
      return z;
    });
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov/konec', async (request) => {
      sluzba.ukoncit(request.params.id);
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: 'Zápůjčka ukončena, medvídek zpět v nemocnici' });
      return { ok: true };
    });
  };

  return { sluzba, http, wsOtevrit, naWebSocket, branaRoutes, sestraRoutes };
}
