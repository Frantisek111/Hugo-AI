import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import type { Dnes, DnesKarta, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import { nastavZdrojeSouhrnu, souhrny } from '../ai/souhrn.js';
import { denUdalosti, statistiky } from '../statistiky.js';
import { getSnapshot, storage, StorageError } from '../storage/index.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export type DnesRouteOptions = {
  requireRelace: (request: FastifyRequest, reply: FastifyReply) => unknown;
  getUpozorneni: () => Upozorneni[];
  nactiPrepis: (id: string) => readonly UlozenaUdalost[];
};

export const dnesRoutes: FastifyPluginAsync<DnesRouteOptions> = async (app, options) => {
  nastavZdrojeSouhrnu(options.getUpozorneni, options.nactiPrepis);
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
    const authorized = await options.requireRelace(request, reply);
    if (authorized === false || authorized === null) {
      if (!reply.sent) throw new StorageError(401, 'Zadejte PIN personálu.');
    }
  });

  app.get('/api/dnes', async (): Promise<Dnes> => {
    const den = denUdalosti();
    const alerts = options.getUpozorneni().filter((alert) => denUdalosti(alert.cas) === den);
    const karty = getSnapshot().zarizeni.flatMap((device): DnesKarta[] => {
      const { id, nazev, umisteni, oddeleni, CHILD_NAME, CHILD_AGE, PROCEDURE } = device;
      const transcript = souhrny.transcript(id, den);
      const repliky = transcript.filter((event) => event.typ === 'replika').length;
      const upozorneni = alerts.filter((alert) => alert.zarizeni === id);
      if (!repliky && !upozorneni.length && !transcript.some((event) => event.typ === 'rozhovor_start' || event.typ === 'rozhovor_konec')) return [];
      return [{
        zarizeni: id, nazev, umisteni, oddeleni, dite: { jmeno: CHILD_NAME, vek: CHILD_AGE, procedura: PROCEDURE },
        ...souhrny.state(id, den, repliky > 0), repliky, upozorneni,
      }];
    });
    return { den, pas: statistiky.pas(den), karty };
  });

  app.post<{ Params: { id: string } }>('/api/dnes/:id/pregenerovat', async ({ params }) => {
    storage.requireDevice(params.id);
    return souhrny.refresh(params.id);
  });
};
