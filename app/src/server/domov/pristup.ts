import type { FastifyInstance, FastifyRequest } from 'fastify';

/**
 * Stejná pojistka pro všechny cesty zařízení, včetně párování, diagnostiky, hlasu a OTA.
 * Kontrolujeme vzor cesty po přijetí těla. Dva předávací příkazy se nesmějí předběhnout,
 * ani když medvídek na první z nich odpovídá několik sekund.
 */
export function chranitZarizeni(app: FastifyInstance, doma: (id: string) => boolean): void {
  const probiha = new Map<string, FastifyRequest>();
  app.addHook('preHandler', async (request, reply) => {
    const cesta = request.routeOptions.url;
    if (!cesta?.startsWith('/api/zarizeni/:id')) return;
    const { id } = request.params as { id: string };
    if (doma(id) && cesta !== '/api/zarizeni/:id/domov/konec') {
      return reply.code(409).send({ chyba: 'Medvídek je zapůjčený domů. Nejdřív ho vraťte v části Zápůjčky domů.' });
    }
    if (['GET', 'HEAD', 'OPTIONS'].includes(request.method)) return;
    if (probiha.has(id)) return reply.code(409).send({ chyba: 'Medvídek ještě vyřizuje předchozí požadavek. Zkuste to za chvíli.' });
    probiha.set(id, request);
  });
  const hotovo = async (request: FastifyRequest) => {
    const id = (request.params as { id?: string } | undefined)?.id;
    if (id && probiha.get(id) === request) probiha.delete(id);
  };
  // Tělo je hotové. Nečekáme na přečtení odpovědi klientem, který mohl mezitím ztratit síť.
  app.addHook('onSend', hotovo);
  app.addHook('onResponse', hotovo);
  app.addHook('onError', hotovo);
}
