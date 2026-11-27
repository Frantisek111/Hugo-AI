/** VLASTNÍK: backend lane. Dočasná verze ze scaffoldu. */
import type { FastifyPluginAsync } from 'fastify';
import { getSnapshot, onChange } from '../storage/index.js';

export const stavRoutes: FastifyPluginAsync = async (app) => {
  app.get('/api/stav', async () => getSnapshot());

  app.get('/api/udalosti', (req, reply) => {
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const send = () => reply.raw.write(`event: snapshot\ndata: ${JSON.stringify(getSnapshot())}\n\n`);
    send();
    const off = onChange(send);
    const ping = setInterval(() => reply.raw.write(': ping\n\n'), 15000);
    req.raw.on('close', () => { off(); clearInterval(ping); });
  });
};
