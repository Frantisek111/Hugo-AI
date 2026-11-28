/**
 * Brána pro medvídky: samostatný server na celé síti (0.0.0.0:<nastaveni.brana.port>).
 * Má jen WebSocket /ws/zarizeni (ověření řeší link/spravce.ts) a HTTP cesty z `pluginy` (OTA).
 * Brána je dostupná z celé sítě: každá přidaná cesta si musí sama ověřit token (link.overToken).
 */
import type { Duplex } from 'node:stream';
import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
import { WebSocketServer, type WebSocket } from 'ws';
import { WS_PATH } from '../shared/protokol.js';

const MAX_ZPRAVA = 64 * 1024;

function odmitnout(socket: Duplex, stav: string): void {
  socket.end(`HTTP/1.1 ${stav}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
}

export const WS_RODIC = '/ws/rodic';

export function vytvorBranu({ naSpojeni, naRodice, pluginy = [] }: {
  naSpojeni: (ws: WebSocket, ip: string, mistniAdresa?: string) => void;
  /** FÁZE 9: živé sledování pro rodiče; token v ?token=, ověří ho modul rodic (prohlížeč smí, Origin se nekontroluje) */
  naRodice?: (ws: WebSocket, token: string, ip: string) => void;
  pluginy?: FastifyPluginAsync[];
}): FastifyInstance {
  // bez logování požadavků: v hlavičkách je token medvídka
  // za Caddy na stejném stroji (VPS): request.ip z X-Forwarded-For jen od 127.0.0.1, jinak by všichni rodiče sdíleli
  // jeden limit pokusů a jeden útočník by zamkl všechny
  const app = Fastify({ logger: false, bodyLimit: MAX_ZPRAVA, requestTimeout: 15_000, trustProxy: '127.0.0.1' });
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_ZPRAVA, perMessageDeflate: false });

  app.server.on('upgrade', (request, socket, head) => {
    socket.on('error', () => socket.destroy());
    const [cesta, dotaz] = (request.url ?? '').split('?');
    if (cesta === WS_RODIC && naRodice) {
      const token = new URLSearchParams(dotaz ?? '').get('token') ?? '';
      if (!token) return odmitnout(socket, '401 Unauthorized');
      return wss.handleUpgrade(request, socket, head, (ws) => naRodice(ws, token, request.socket.remoteAddress ?? ''));
    }
    if (cesta !== WS_PATH) return odmitnout(socket, '404 Not Found');
    // Hlavičku Origin posílá prohlížeč, medvídek ne: cizí webová stránka se za medvídka vydávat nesmí.
    if (request.headers.origin !== undefined) return odmitnout(socket, '403 Forbidden');
    wss.handleUpgrade(request, socket, head, (ws) => naSpojeni(ws, request.socket.remoteAddress ?? '', request.socket.localAddress));
  });
  app.addHook('preClose', async () => {
    for (const klient of wss.clients) klient.terminate();
  });

  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ chyba: 'Neznámá cesta.' }));
  app.setErrorHandler((error: { statusCode?: number; code?: string; name: string }, _request, reply) => {
    const kod = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    if (kod === 500) console.error(`Brána: požadavek se nepodařilo zpracovat (${error.code ?? error.name}).`);
    void reply.code(kod).send({ chyba: kod === 500 ? 'Chyba serveru.' : 'Požadavek nelze zpracovat.' });
  });

  for (const plugin of pluginy) void app.register(plugin);
  return app;
}
