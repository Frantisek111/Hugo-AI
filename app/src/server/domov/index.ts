/**
 * HUGO DOMŮ: cesty pro rodiče (brána 3001 / relay, Bearer token) a pro sestru (místní API, Záznam činností).
 * Kontrakt: shared/domov.ts. Logy bez jmen, PINů a tokenů.
 */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { ZAPUJCKA_VYCHOZI_DNI, type PotvrzeniAktivaceRodice, type PotvrzeniZapujcky, type PrehledDomova } from '../../shared/domov.js';
import { CilPredani } from '../../shared/predani.js';
import { denZ } from '../events/soubory.js';
import { requireLocalRequest, sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, NEPRIHLASEN, odmitnoutZmenuPohledu, prihlasenyZPozadavku, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { zachytitPristup, ZmenaPohledu } from '../ucty/sluzba.js';
import { ChybaUctu } from '../ucty/uloziste.js';
import { SluzbaDomova, type ZavislostiDomova } from './sluzba.js';
import { ChybaDomova, Nastaveni } from './ucty.js';

const Aktivace = z.object({ kod: z.string().max(20), pin: z.string().max(12) }).strict();
const Prihlaseni = z.object({ ucet: z.string().max(64), pin: z.string().max(12) }).strict();
const Precteno = z.union([
  z.object({ id: z.string().uuid() }).strict(),
  z.object({
    zpravy: z.array(z.string().uuid()).min(1).max(100)
      .refine((ids) => new Set(ids).size === ids.length, 'Každou zprávu vyberte jen jednou.'),
  }).strict(),
]);
const NovyUcet = z.object({
  oddeleni: z.string().trim().min(1, 'Vyberte oddělení.').max(80),
  jmeno: z.string().trim().min(1, 'Zadejte jméno rodiče.').max(60),
  dite: z.string().trim().min(1, 'Zadejte jméno dítěte.').max(40),
}).strict();
const Revize = z.object({ revize: z.string().uuid() }).strict();
const Cil = CilPredani.extend({ oddeleni: CilPredani.shape.oddeleni.min(1) });
const Pujcit = Revize.extend({ ucet: z.string().uuid(), do: z.string().date().optional(), cil: Cil.optional() }).strict();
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
        const { od } = validBody(Prikaz, telo);
        return { status: 200, telo: await sluzba.najit(id, od, () => ucty.overit(token)) };
      }
      if (metoda === 'GET' && cesta === '/api/rodic/upozorneni') return { status: 200, telo: sluzba.schranka(id) };
      if (metoda === 'POST' && cesta === '/api/rodic/upozorneni/precteno') {
        const vyber = validBody(Precteno, telo);
        sluzba.precteno(id, 'id' in vyber ? [vyber.id] : vyber.zpravy);
        return { status: 200, telo: 'id' in vyber ? { ok: true } : { ok: true, zpravy: vyber.zpravy } };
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
    const kontroly = new WeakMap<FastifyRequest, ReturnType<typeof zachytitPristup>>();
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof ChybaDomova) return reply.code(error.status).send({ chyba: error.message });
      if (error instanceof ZmenaPohledu) return odmitnoutZmenuPohledu(reply, error);
      if (error instanceof ChybaUctu) return reply.code(error.statusCode).send({ chyba: error.message });
      return sendApiError(error, reply);
    });
    app.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      requireLocalRequest(request);
      if (request.routeOptions.url?.startsWith('/api/zarizeni/')) {
        const p = prihlasenyZPozadavku(request);
        if (p) kontroly.set(request, zachytitPristup(p));
      }
      return requireUzivatel(request, reply);
    });
    function overOddeleni(request: FastifyRequest, oddeleni: string) {
      if (!vidiOddeleni(request.uzivatel!, oddeleni)) throw new ChybaDomova(403, BEZ_OPRAVNENI);
    }
    function overUcet(request: FastifyRequest, id: string) {
      const u = ucty.ucet(id);
      overOddeleni(request, u.oddeleni);
      return u.revize;
    }
    function overZmenu(request: FastifyRequest, id: string, ocekavana?: string) {
      const revize = overUcet(request, id);
      if (revize !== (ocekavana ?? validBody(Revize, request.body).revize)) {
        throw new ChybaDomova(409, 'Přístup nebo zápůjčka se mezitím změnily. Zkontrolujte aktuální údaje.');
      }
    }
    function pristup(): PrehledDomova['pristup'] {
      if (!d.verejnaUrl()) return 'vypnuto';
      if (!d.tunelPripojen) return 'zkouska';
      return d.tunelPripojen() ? 'pripojeno' : 'odpojeno';
    }
    function overDostupnost() {
      const stav = pristup();
      if (stav === 'vypnuto') throw new ChybaDomova(503, 'Přístup pro rodiče není nastavený. Požádejte správce Centra.');
      if (stav === 'odpojeno') throw new ChybaDomova(503, 'Spojení s aplikací rodičů se přerušilo. Zkuste to po obnovení spojení.');
    }
    function datum() {
      const ted = new Date(d.now?.() ?? Date.now());
      const dnes = denZ(ted);
      ted.setDate(ted.getDate() + ZAPUJCKA_VYCHOZI_DNI);
      return { dnes, vychoziDo: denZ(ted) };
    }
    function pristupPredani(request: FastifyRequest, revize: string) {
      const kontrola = kontroly.get(request);
      if (!kontrola) throw new ChybaDomova(401, NEPRIHLASEN);
      return {
        revize,
        overit(oddeleni: string) {
          const { uzivatel } = kontrola(prihlasenyZPozadavku(request));
          if (!vidiOddeleni(uzivatel, oddeleni)) throw new ChybaDomova(403, BEZ_OPRAVNENI);
        },
      };
    }
    const uctyPro = (r: FastifyRequest) => ucty.seznam().filter((u) => vidiOddeleni(r.uzivatel!, u.oddeleni));
    const zapujckyPro = (r: FastifyRequest) => Object.fromEntries(
      Object.entries(sluzba.zapujcky()).filter(([id, z]) =>
        vidiOddeleni(r.uzivatel!, z.oddeleni) && vidiOddeleni(r.uzivatel!, d.getDevice(id)?.oddeleni)),
    );
    app.get('/api/domov', async (request): Promise<PrehledDomova> => ({
      pristup: pristup(), ...datum(), ucty: uctyPro(request), zapujcky: zapujckyPro(request),
    }));
    app.get('/api/domov/ucty', async (request) => uctyPro(request));
    app.get('/api/domov/zapujcky', async (request) => zapujckyPro(request));
    app.post('/api/domov/ucty', async (request) => {
      const nove = validBody(NovyUcet, request.body);
      overOddeleni(request, nove.oddeleni);
      if (!d.oddeleni().includes(nove.oddeleni)) throw new ChybaDomova(400, 'Vyberte existující oddělení.');
      overDostupnost();
      const u = ucty.vytvorit(nove);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče vytvořen' });
      return u;
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/aktivace', async (request): Promise<PotvrzeniAktivaceRodice> => {
      overZmenu(request, request.params.id);
      overDostupnost();
      const a = ucty.aktivace(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Aktivační kód pro telefon rodiče (72 h)' });
      return { ...a, ucet: request.params.id };
    });
    app.post<{ Params: { id: string } }>('/api/domov/ucty/:id/odhlasit', async (request) => {
      overZmenu(request, request.params.id);
      ucty.odhlasit(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Telefon rodiče odhlášen' });
      return { ok: true };
    });
    app.delete<{ Params: { id: string } }>('/api/domov/ucty/:id', async (request) => {
      overZmenu(request, request.params.id);
      ucty.smazat(request.params.id);
      zaznamenatCinnost(request, { akce: 'rodic_ucet', popis: 'Účet rodiče smazán' });
      return { ok: true };
    });
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov', async (request): Promise<PotvrzeniZapujcky> => {
      const b = validBody(Pujcit, request.body);
      overZmenu(request, b.ucet, b.revize);
      overDostupnost();
      const doKdy = b.do ?? datum().vychoziDo;
      const z = await sluzba.pujcit(request.params.id, b.ucet, doKdy, { ...pristupPredani(request, b.revize), cil: b.cil });
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: `Půjčen domů do ${doKdy}` });
      return { ...z, zarizeni: request.params.id };
    });
    app.post<{ Params: { id: string } }>('/api/zarizeni/:id/domov/konec', async (request) => {
      const puvodni = validBody(Vratit, request.body);
      const revize = overUcet(request, puvodni.ucet);
      await sluzba.ukoncit(request.params.id, puvodni, pristupPredani(request, revize));
      zaznamenatCinnost(request, { akce: 'zapujcka', zarizeni: request.params.id, popis: 'Zápůjčka ukončena, medvídek zpět v nemocnici' });
      return { ok: true };
    });
  };

  return { sluzba, http, wsOtevrit, naWebSocket, branaRoutes, sestraRoutes };
}
