import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { Diagnostika } from '../../shared/api.js';
import { DevicePatch } from '../../shared/schema.js';
import { faze2 } from '../events/hooks.js';
import { storage, StorageError, validBody } from '../storage/index.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export const zarizeniRoutes: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.post('/api/zarizeni', async (request, reply) => reply.code(201).send(storage.add(request.body ?? {})));

  app.put<{ Params: { id: string } }>('/api/zarizeni/:id', async ({ params, body }) =>
    storage.patch(params.id, validBody(DevicePatch.strict(), body)));

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id', async ({ params }) => {
    storage.remove(params.id);
    await faze2.smazano(params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/nove-dite', async ({ params }) => {
    const updated = storage.patch(params.id, { CHILD_NAME: '', CHILD_AGE: '', pamet: [] });
    await faze2.noveDite(params.id);
    return updated;
  });

  app.delete<{ Params: { id: string; index: string } }>('/api/zarizeni/:id/pamet/:index', async ({ params }) => {
    const index = validBody(z.string().regex(/^\d+$/, 'Neplatný pořadový index.'), params.index);
    return storage.patch(params.id, (device) => {
      if (Number(index) >= device.pamet.length) throw new StorageError(404, 'Vzpomínka nebyla nalezena.');
      return { pamet: device.pamet.filter((_fact, i) => i !== Number(index)) };
    });
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id/pamet', async ({ params }) =>
    storage.patch(params.id, { pamet: [] }));

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/diagnostika', async ({ params }): Promise<Diagnostika> => {
    const device = storage.requireDevice(params.id);
    const seed = [...device.id].reduce((acc, char) => (acc * 31 + char.charCodeAt(0)) % 997, 0);
    return {
      ukazkova: true,
      firmware_verze: device.firmware_verze,
      prumerna_odezva_ms: 850 + seed,
      rozhovoru_dnes: seed % 9,
      wifi_signal_dbm: -40 - seed % 30,
      posledni_restart: device.posledni_aktivita,
      posledni_chyby: device.stav === 'chyba'
        ? [{ cas: device.posledni_aktivita, zprava: 'Připojení k Wi-Fi bylo přerušeno.' }]
        : [],
    };
  });
};
