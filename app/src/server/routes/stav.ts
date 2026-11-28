import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { getSnapshot, onChange, storage, StorageError } from '../storage/index.js';

const streams = new Set<FastifyReply['raw']>();

export function publishSse(event: 'upozorneni' | 'rozhovor', data: unknown): void {
  const frame = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const stream of streams) writeFrame(stream, frame);
}

export function writeFrame(stream: FastifyReply['raw'], frame: string): void {
  if (stream.destroyed || stream.writableEnded) return;
  if (stream.writableLength > 256 * 1024) stream.destroy();
  else stream.write(frame);
}

export function sendApiError(error: unknown, reply: FastifyReply): void {
  if (error instanceof StorageError) {
    void reply.code(error.statusCode).send({ chyba: error.message, pole: error.pole });
    return;
  }
  const status = error && typeof error === 'object' && 'statusCode' in error ? error.statusCode : undefined;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    void reply.code(status).send({ chyba: 'Požadavek má neplatný formát.' });
    return;
  }
  void reply.code(500).send({ chyba: 'Operaci se nepodařilo dokončit.' });
}

export function requireLocalRequest(request: FastifyRequest): void {
  const host = request.headers.host ?? '';
  const origin = request.headers.origin;
  const loopback = /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(host);
  if (!loopback || request.headers['sec-fetch-site'] === 'cross-site' || (origin && origin !== `http://${host}`)) {
    throw new StorageError(403, 'Tato funkce je dostupná pouze z místní aplikace.');
  }
}

export const stavRoutes: FastifyPluginAsync = async (app) => {
  const stop = storage.start();
  const connections = new Set<FastifyReply['raw']>();
  app.addHook('preClose', async () => {
    for (const stream of connections) stream.end();
  });
  app.addHook('onClose', async () => { await stop(); });
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));
  app.get('/api/stav', async (_request, reply) => reply.header('Cache-Control', 'no-store').send(getSnapshot()));

  app.get('/api/udalosti', (_request, reply) => {
    reply.hijack();
    const stream = reply.raw;
    stream.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    });
    const send = () => writeFrame(stream, `event: snapshot\ndata: ${JSON.stringify(getSnapshot())}\n\n`);
    const off = onChange(send);
    // pojmenovaná událost, ne komentář: klient podle ní pozná potichu mrtvé spojení (hooks/useLive.ts)
    const ping = setInterval(() => writeFrame(stream, 'event: ping\ndata: {}\n\n'), 15_000);
    connections.add(stream);
    streams.add(stream);
    stream.once('close', () => {
      off();
      clearInterval(ping);
      streams.delete(stream);
      connections.delete(stream);
    });
    send();
  });
};
