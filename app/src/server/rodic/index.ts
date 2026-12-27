/**
 * FÁZE 9: cesty pro rodiče (brána 3001 nebo relay) a pro sestru (místní API). Rodič vidí jen svou jednu návštěvu:
 * token se ověřuje u každého požadavku i u každého WebSocketu. Logy bez jmen, tokenů a textu prosby.
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { WebSocket } from 'ws';
import { z } from 'zod';
import { PLAN_MAX, type PotvrzeniPozvanky } from '../../shared/rodic.js';
import { Device, Procedura } from '../../shared/schema.js';
import { sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { ChybaRodice, SluzbaRodicu, type ZavislostiRodicu } from './sluzba.js';
import type { VyberPacienta } from '../iris/vyber.js';


/** transport nezávislý: stejné pro bránu i relay (TunelZprava) */
export interface HandlerRodicu {
  http(req: { metoda: string; cesta: string; autorizace?: string; ip: string; telo?: unknown }): Promise<{ status: number; telo: unknown }>;
  wsOtevrit(token: string, ip: string, posli: (data: unknown) => void, zavri: (duvod?: string) => void): { zavrit(): void };
}

const Pripojeni = z.object({ kod: z.string().max(20) }).strict();
const Zruseni = z.object({ revize: z.string().uuid() }).strict();
const Pozvani = z.object({ revize: Zruseni.shape.revize.nullable().default(null) }).strict();
const Priprava = z.object({
  plan: z.string().trim().max(PLAN_MAX).optional(),
  pripraveno: z.array(z.string().max(20)).max(10).optional(),
}).strict();
export const NovaNav = z.object({
  jmeno: z.string().trim().min(1, 'Zadejte křestní jméno.').max(40),
  vek: z.string().trim().pipe(Device.shape.CHILD_AGE).default(''),
  vysetreni: Procedura,
  oddeleni: z.string().trim().min(1).max(80),
  cas: z.string().datetime({ offset: true }).optional(),
  fhir_patient: z.string().trim().regex(/^(?!\.{1,2}$)[A-Za-z0-9\-.]{1,64}$/, 'Neplatný identifikátor pacienta.').optional(),
  fhir_vyber: z.string().uuid().optional(),
}).strict();

export function vytvoritRodice(d: ZavislostiRodicu & { vyberPacienta?: VyberPacienta }) {
  const sluzba = new SluzbaRodicu(d);
  d.kniha.nastavInfoRodic((id) => sluzba.info(id));
  const udrzba = setInterval(() => { try { sluzba.udrzba(); } catch { /* příště */ } }, 10 * 60_000);

  const handler: HandlerRodicu = {
    async http({ metoda, cesta, autorizace, ip, telo }) {
      try {
        const token = /^Bearer\s+(\S+)$/i.exec(autorizace ?? '')?.[1];
        if (metoda === 'POST' && cesta === '/api/rodic/pripojit') {
          const { kod } = validBody(Pripojeni, telo);
          return { status: 200, telo: sluzba.pripojit(kod, ip) };
        }
        if (metoda === 'GET' && cesta === '/api/rodic/navsteva') return { status: 200, telo: sluzba.snapshot(sluzba.overit(token)) };
        if (metoda === 'POST' && cesta === '/api/rodic/priprava') {
          const id = sluzba.overit(token);
          return { status: 200, telo: sluzba.priprava(id, validBody(Priprava, telo)) };
        }
        return { status: 404, telo: { chyba: 'Neznámá cesta.' } };
      } catch (e) {
        if (e instanceof ChybaRodice) return { status: e.status, telo: { chyba: e.message } };
        if (e instanceof StorageError) return { status: e.statusCode, telo: { chyba: e.message } };
        return { status: 500, telo: { chyba: 'Chyba serveru.' } };
      }
    },
    wsOtevrit(token, _ip, posli, zavri) {
      let id: string;
      try { id = sluzba.overit(token); } catch { zavri('neplatný token'); return { zavrit: () => {} }; }
      let zavreno = false;
      let ping: NodeJS.Timeout | undefined;
      let odhlasit: (() => void) | undefined;
      const zavrit = () => {
        zavreno = true;
        clearInterval(ping);
        odhlasit?.();
      };
      const dorucit = (data: unknown) => {
        if (zavreno) return;
        try {
          // Přístup končí i bez nových událostí z medvídka.
          if (sluzba.overit(token) === id && (data as { typ?: string }).typ !== 'konec') {
            posli(data);
            return;
          }
        } catch { /* do veřejné odpovědi nesmí příčina ani údaje dítěte */ }
        zavrit();
        zavri('přístup vypršel');
      };
      odhlasit = sluzba.odebirat(id, dorucit);
      if (zavreno) odhlasit();
      else ping = setInterval(() => dorucit({ typ: 'ping', ts: Math.floor(Date.now() / 1000) }), 20_000);
      return { zavrit };
    },
  };

  /** HTTP na bráně 3001 (z internetu jen přes Caddy / relay) */
  const branaRoutes: FastifyPluginAsync = async (app) => {
    const odpovedet = async (request: FastifyRequest, reply: { code(n: number): { send(b: unknown): unknown }; header(k: string, v: string): unknown }) => {
      reply.header('Cache-Control', 'no-store');
      reply.header('Access-Control-Allow-Origin', '*');
      const r = await handler.http({
        metoda: request.method, cesta: request.url.split('?')[0], autorizace: request.headers.authorization,
        ip: request.ip, telo: request.body,
      });
      return reply.code(r.status).send(r.telo);
    };
    app.options('/api/rodic/*', async (_request, reply) => reply
      .header('Access-Control-Allow-Origin', '*').header('Access-Control-Allow-Headers', 'Authorization, Content-Type')
      .header('Access-Control-Allow-Methods', 'GET, POST, PUT').code(204).send());
    app.post('/api/rodic/pripojit', odpovedet);
    app.get('/api/rodic/navsteva', odpovedet);
    app.post('/api/rodic/priprava', odpovedet);
  };

  /** WebSocket /ws/rodic?token=… z brány */
  function naWebSocket(ws: WebSocket, token: string, ip: string): void {
    const spojeni = handler.wsOtevrit(token, ip, (data) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(data));
    }, (duvod) => ws.close(4001, (duvod ?? '').slice(0, 60)));
    ws.on('close', () => spojeni.zavrit());
    ws.on('message', () => { /* rodič nic neposílá */ });
  }

  /** místní API pro sestru: návštěvy dopředu, pozvánka rodiče, uzavření */
  const sestraRoutes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof ChybaRodice) return reply.code(error.status).send({ chyba: error.message });
      return sendApiError(error, reply);
    });
    app.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return requireUzivatel(request, reply);
    });
    const vlastni = (request: FastifyRequest, id: string) => {
      const n = d.kniha.podleId(id);
      if (!n) throw new StorageError(404, 'Návštěva neexistuje.');
      if (!vidiOddeleni(request.uzivatel!, n.oddeleni)) throw new ChybaRodice(403, BEZ_OPRAVNENI);
      return n;
    };

    app.post('/api/navstevy', async (request) => {
      const { fhir_vyber, ...nova } = validBody(NovaNav, request.body);
      if (!vidiOddeleni(request.uzivatel!, nova.oddeleni)) throw new ChybaRodice(403, BEZ_OPRAVNENI);
      if (d.oddeleni && !d.oddeleni().includes(nova.oddeleni)) throw new ChybaRodice(400, 'Vyberte existující oddělení.');
      if (fhir_vyber && !nova.fhir_patient) throw new ChybaRodice(409, 'Vyberte dítě znovu v nemocničním systému.');
      let vazba: string | undefined;
      if (nova.fhir_patient) {
        if (!d.vyberPacienta) throw new ChybaRodice(409, 'Nemocniční systém není připojen.');
        vazba = d.vyberPacienta.vybrat(request.relaceId, nova.fhir_patient, fhir_vyber, nova.jmeno, nova.vek, nova.oddeleni);
      }
      const n = d.kniha.naplanovat(nova, vazba);
      if (nova.fhir_patient) d.vyberPacienta!.zapomenout(request.relaceId, nova.fhir_patient);
      zaznamenatCinnost(request, { akce: 'vydat', popis: `Naplánovaná návštěva (${nova.oddeleni})` });
      return n;
    });
    app.post<{ Params: { id: string } }>('/api/navstevy/:id/rodic', async (request) => {
      vlastni(request, request.params.id);
      sluzba.overitPozvanku(request.params.id, validBody(Pozvani, request.body ?? {}).revize);
      const p = sluzba.pozvat(request.params.id);
      zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: 'Pozvánka rodiče vytvořena' });
      return { ...p, navsteva: request.params.id } satisfies PotvrzeniPozvanky;
    });
    app.delete<{ Params: { id: string } }>('/api/navstevy/:id/rodic', async (request) => {
      vlastni(request, request.params.id);
      sluzba.overitPozvanku(request.params.id, validBody(Zruseni, request.body).revize);
      sluzba.zneplatnit(request.params.id);
      zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: 'Pozvánka rodiče zneplatněna' });
      return { ok: true };
    });
    app.post<{ Params: { id: string } }>('/api/navstevy/:id/uzavrit', async (request) => {
      const puvodni = vlastni(request, request.params.id);
      if (puvodni.konec) {
        // Vrácení už uzavřelo návštěvu. Dokončit případný úklid bez druhého záznamu v deníku.
        sluzba.uzavreno(request.params.id);
        return puvodni;
      }
      if (puvodni.zarizeni) {
        throw new ChybaRodice(409, 'Návštěva má přiděleného medvídka. Ukončete ji vrácením medvídka.');
      }
      if (puvodni.anonymizovano || puvodni.stav !== 'ceka') throw new ChybaRodice(409, 'Návštěva už není v čekárně.');
      const { revize } = validBody(Pozvani, request.body ?? {});
      if ((puvodni.rodic?.revize ?? null) !== revize) {
        throw new ChybaRodice(409, 'Přístup rodiče se mezitím změnil. Před uzavřením zkontrolujte návštěvu v čekárně.');
      }
      const n = d.kniha.uzavrit(request.params.id)!;
      sluzba.uzavreno(request.params.id);
      zaznamenatCinnost(request, { akce: 'vratit', popis: 'Návštěva uzavřena' });
      return n;
    });
  };

  return { sluzba, handler, branaRoutes, naWebSocket, sestraRoutes, zastavit: () => { clearInterval(udrzba); sluzba.zastavit(); } };
}
