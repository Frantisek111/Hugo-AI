/** Upozornění pro přihlášený personál: seznam, „Převzato", „Ponechat pro hlášení" (viz shared/udalosti.ts). */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { KnihaUpozorneni } from '../alerts/engine.js';
import { Jmeno, requireRelace } from '../relace.js';

const Prevzeti = z.object({ jmeno: Jmeno });
const Ponechani = z.object({ ponechat: z.boolean() });

const nenalezeno = (reply: FastifyReply) => reply.code(404).send({ chyba: 'Upozornění nebylo nalezeno.' });

export const upozorneniRoutes = (kniha: KnihaUpozorneni): FastifyPluginAsync => async (app) => {
  app.addHook('preHandler', requireRelace);

  app.get('/api/upozorneni', async () => kniha.vse());

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/prevzit', async (request, reply) => {
    const telo = Prevzeti.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Zadejte své jméno (nejvýše 60 znaků).' });
    return kniha.prevzit(request.params.id, telo.data.jmeno) ?? nenalezeno(reply);
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/ponechat', async (request, reply) => {
    const telo = Ponechani.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Chybí volba, zda upozornění ponechat.' });
    return kniha.ponechat(request.params.id, telo.data.ponechat) ?? nenalezeno(reply);
  });
};
