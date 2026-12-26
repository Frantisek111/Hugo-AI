/**
 * HUGO DOMŮ: cesty pro rodiče (brána 3001 / relay, Bearer token) a pro sestru (místní API, Záznam činností).
 * Kontrakt: shared/domov.ts. Logy bez jmen, PINů a tokenů.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { ZAPUJCKA_VYCHOZI_DNI } from '../../shared/domov.js';
import { denZ } from '../events/soubory.js';
import { requireLocalRequest, sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { SluzbaDomova, type ZavislostiDomova } from './sluzba.js';
import { ChybaDomova, Nastaveni } from './ucty.js';

const Aktivace = z.object({ kod: z.string().max(20), pin: z.string().max(12) }).strict();
const Prihlaseni = z.object({ ucet: z.string().max(64), pin: z.string().max(12) }).strict();
const Precteno = z.object({ id: z.string().uuid().optional() }).strict();
const NovyUcet = z.object({
  oddeleni: z.string().trim().min(1, 'Vyberte oddělení.').max(80),
  jmeno: z.string().trim().min(1, 'Zadejte jméno rodiče.').max(60),
  dite: z.string().trim().min(1, 'Zadejte jméno dítěte.').max(40),
}).strict();
const Pujcit = z.object({ ucet: z.string().uuid(), do: z.string().date().optional() }).strict();
const Vratit = z.object({ ucet: z.string().uuid(), od: z.string().datetime() }).strict();
const Prikaz = Vratit.pick({ od: true });
const Zmena = Nastaveni.extend(Prikaz.shape);

/** cesty rodiče pod /api/rodic/, které obsluhuje tenhle modul (ostatní patří návštěvám, rodic/index.ts) */
export const CESTY_DOMOV: readonly ['GET' | 'POST' | 'PUT', string][] = [
  ['POST', '/api/rodic/aktivovat'], ['POST', '/api/rodic/prihlasit'], ['GET', '/api/rodic/ja'],
  ['GET', '/api/rodic/medvidek'], ['GET', '/api/rodic/medvidek/nastaveni'], ['PUT', '/api/rodic/medvidek/nastaveni'],
  ['POST', '/api/rodic/medvidek/najit'], ['GET', '/api/rodic/upozorneni'], ['POST', '/api/rodic/upozorneni/precteno'],
];
export const jeCestaDomov = (metoda: string, cesta: string) => CESTY_DOMOV.some(([m, c]) => m === metoda && c === cesta);

export function vytvoritDomov(d: ZavislostiDomova) {
  const sluzba = new SluzbaDomova(d);
  const { ucty } = sluzba;

  async function http(req: { metoda: string; cesta: string; autorizace?: string; ip: string; telo?: unknown }): Promise<{ status: number; telo: unknown }> {
    try {
      const token = /^Bearer\s+(\S+)$/i.exec(req.autorizace ?? '')?.[1];
      const { metoda, cesta, telo } = req;
      if (!jeCestaDomov(metoda, cesta)) return { status: 404, telo: { chyba: 'Neznámá cesta.' } };
      if (metoda === 'POST' && cesta === '/api/rodic/aktivovat') {
        const b = validBody(Aktivace, telo);
        return { status: 200, telo: await ucty.aktivovat(b.kod, b.pin, req.ip) };
      }
      if (metoda === 'POST' && cesta === '/api/rodic/prihlasit') {
        const b = validBody(Prihlaseni, telo);
        return { status: 200, telo: await ucty.prihlasit(b.ucet, b.pin, token) };
      }
      const id = ucty.overit(token);
      if (metoda === 'GET' && cesta === '/api/rodic/ja') return { status: 200, telo: sluzba.ja(id) };
      if (metoda === 'GET' && cesta === '/api/rodic/medvidek') return { status: 200, telo: sluzba.medvidek(id) ?? { zapujcka: null } };
      if (metoda === 'GET' && cesta === '/api/rodic/medvidek/nastaveni') return { status: 200, telo: sluzba.nastaveni(id) };
      if (metoda === 'PUT' && cesta === '/api/rodic/medvidek/nastaveni') {
        const { od, ...nastaveni } = validBody(Zmena, telo);
        return { status: 200, telo: sluzba.zmenitNastaveni(id, od, nastaveni) };
      }
      if (metoda === 'POST' && cesta === '/api/rodic/medvidek/najit') {
        return { status: 200, telo: await sluzba.najit(id, validBody(Prikaz, telo).od) };
      }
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
    try { id = ucty.overit(token); } catch { return null; }
    const ping = setInterval(() => {
      sluzba.vyslatStav(id); // i bez zprávy ze zařízení se musí projevit konec zápůjčky
      posli({ typ: 'ping', ts: Math.floor(Date.now() / 1000) });
    }, 20_000);
    const odhlasit = sluzba.odebirat(id, {
      posli,
      zavri: () => { clearInterval(ping); zavri('přístup vypršel'); },
    });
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
    for (const [method, url] of CESTY_DOMOV) app.route({ method, url, handler: odpovedet });
  };

  /** místní API pro sestru a správce */
  const sestraRoutes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof ChybaDomova) return reply.code(error.status).send({ chyba: error.message });
      return sendApiError(error, reply);
    });
    app.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      requireLocalRequest(request);
      return requireUzivatel(request, reply);
    });
    function overOddeleni(request: FastifyRequest, oddeleni: string) {
      if (!vidiOddeleni(request.uzivatel!, oddeleni)) throw new ChybaDomova(403, BEZ_OPRAVNENI);
    }
    function overUcet(request: FastifyRequest, id: string) {
      overOddeleni(request, ucty.ucet(id).oddeleni);
    }
    function overZarizeni(request: FastifyRequest, id: string) {
      const zar = d.getDevice(id);
      if (!zar) throw new ChybaDomova(404, 'Medvídek neexistuje.');
      overOddeleni(request, zar.oddeleni);
    }
    app.get('/api/domov/ucty', async (request) => ucty.seznam().filter((u) => vidiOddeleni(request.uzivatel!, u.oddeleni)));
    app.post('/api/domov/ucty', async (request) => {
      const nove = validBody(NovyUcet, request.body);
      overOddeleni(request, nove.oddeleni);
      if (!d.oddeleni().includes(nove.oddeleni)) throw new ChybaDomova(400, 'Vyberte existující oddělení.');
      const u = ucty.vytvorit(nove);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče vytvořen' });
      return u;
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/aktivace', async (request) => {
      overUcet(request, request.params.id);
      const a = ucty.aktivace(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Aktivační kód pro telefon rodiče (72 h)' });
      return a;
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/odhlasit', async (request) => {
      overUcet(request, request.params.id);
      ucty.odhlasit(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Telefon rodiče odhlášen' });
      return { ok: true };
    });
    app.delete<{ Params: { id: string } }>('/api/domov/ucty/:id', async (request) => {
      overUcet(request, request.params.id);
      ucty.smazat(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče smazán' });
      return { ok: true };
    });
    app.get('/api/domov/zapujcky', async (request) => Object.fromEntries(
      Object.entries(sluzba.zapujcky()).filter(([id, z]) =>
        vidiOddeleni(request.uzivatel!, z.oddeleni) && vidiOddeleni(request.uzivatel!, d.getDevice(id)?.oddeleni)),
    ));
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov', async (request) => {
      const b = validBody(Pujcit, request.body);
      overUcet(request, b.ucet);
      overZarizeni(request, request.params.id);
      const doKdy = b.do ?? denZ((d.now?.() ?? Date.now()) + ZAPUJCKA_VYCHOZI_DNI * 86_400_000);
      const z = await sluzba.pujcit(request.params.id, b.ucet, doKdy);
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: `Půjčen domů do ${doKdy}` });
      return z;
    });
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov/konec', async (request) => {
      const puvodni = validBody(Vratit, request.body);
      overZarizeni(request, request.params.id);
      overUcet(request, puvodni.ucet);
      await sluzba.ukoncit(request.params.id, puvodni);
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: 'Zápůjčka ukončena, medvídek zpět v nemocnici' });
      return { ok: true };
    });
  };

  return { sluzba, http, wsOtevrit, naWebSocket, branaRoutes, sestraRoutes };
}
