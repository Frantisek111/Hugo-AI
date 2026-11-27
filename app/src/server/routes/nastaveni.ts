import { spawn } from 'node:child_process';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { appendHistory, readHistory } from '../history.js';
import { DATA_DIR } from '../paths.js';
import { describeSecret, readSecrets, secretKeys, writeSecret } from '../secrets.js';
import { getSettings, notifyChange, storage, StorageError, validBody } from '../storage/index.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export const nastaveniRoutes: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.put('/api/nastaveni', async ({ body }) => storage.patchSettings(body));

  app.get('/api/tajne', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const secrets = readSecrets();
    return secretKeys(getSettings()).map((key) => describeSecret(key, secrets[key]));
  });

  app.put<{ Params: { klic: string } }>('/api/tajne/:klic', async ({ params, body }, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { klic } = params;
    if (!secretKeys(getSettings()).includes(klic)) throw new StorageError(404, 'Neznámý klíč.');
    const { hodnota } = validBody(z.object({
      hodnota: z.string().max(4096, 'Nejvýše 4096 znaků.'),
    }).strict(), body);
    if ((readSecrets()[klic] ?? '') !== hodnota) {
      if (!writeSecret(klic, hodnota)) throw new StorageError(400, 'Tuto hodnotu nelze uložit do souboru .env.');
      try {
        appendHistory([{ zarizeni: 'nastaveni', pole: klic, stara: '***', nova: '***' }]);
      } finally {
        notifyChange();
      }
    }
    return describeSecret(klic, hodnota);
  });

  app.get<{ Querystring: { zarizeni?: string } }>('/api/historie', async ({ query }, reply) => {
    reply.header('Cache-Control', 'no-store');
    return readHistory(query.zarizeni);
  });

  app.post('/api/system/otevrit-slozku', async () => {
    if (process.platform !== 'win32') throw new StorageError(501, 'Otevření složky je dostupné ve Windows.');
    await new Promise<void>((resolve, reject) => {
      const child = spawn('explorer.exe', [DATA_DIR], { detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return { ok: true };
  });
};
