import { spawn } from 'node:child_process';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { appendHistory, readHistory } from '../history.js';
import { DATA_DIR } from '../paths.js';
import { describeSecret, readSecrets, secretKeys, writeSecret } from '../secrets.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export const nastaveniRoutes: FastifyPluginAsync<{ store?: YamlStorage }> = async (app, volby) => {
  const store = volby.store ?? storage;
  const spravce = { onRequest: requireSpravce };
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.put('/api/nastaveni', spravce, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const nastaveni = store.patchSettings(request.body);
    const pole = Object.keys(request.body as object);
    if (pole.length) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Změněno nastavení: ${pole.join(', ')}` });
    return nastaveni;
  });

  app.get('/api/tajne', spravce, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const secrets = readSecrets();
    return secretKeys(store.getSettings()).map((key) => describeSecret(key, secrets[key]));
  });

  app.put<{ Params: { klic: string } }>('/api/tajne/:klic', spravce, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const { params, body } = request;
    const { klic } = params;
    if (!secretKeys(store.getSettings()).includes(klic)) throw new StorageError(404, 'Neznámý klíč.');
    const { hodnota } = validBody(z.object({
      hodnota: z.string().max(4096, 'Nejvýše 4096 znaků.'),
    }).strict(), body);
    if ((readSecrets()[klic] ?? '') !== hodnota) {
      if (!writeSecret(klic, hodnota)) throw new StorageError(400, 'Tuto hodnotu nelze uložit do souboru .env.');
      zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: klic.startsWith('WIFI_PASS_') ? 'Změněno heslo k Wi-Fi' : `Změněn klíč ${klic}` });
      try {
        appendHistory([{ zarizeni: 'nastaveni', pole: klic, stara: '***', nova: '***' }]);
      } finally {
        store.notifyChange();
      }
    }
    return describeSecret(klic, hodnota);
  });

  app.get<{ Querystring: { zarizeni?: string } }>('/api/historie', { onRequest: requireUzivatel }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const u = request.uzivatel!;
    if (u.role !== 'spravce') store.reload();
    try {
      // I kdyby se některé zařízení jmenovalo „nastaveni“, globální změny patří jen správci.
      return readHistory(request.query.zarizeni, undefined, u.role === 'spravce' ? undefined :
        (id) => id !== 'nastaveni' && vidiOddeleni(u, store.getDevice(id)?.oddeleni));
    } catch {
      throw new StorageError(500, 'Historii změn nelze načíst. Požádejte správce o kontrolu souboru historie.log a oprávnění ke čtení.');
    }
  });

  // složka s daty obsahuje i přepisy dětí, proto jen správce
  app.post('/api/system/otevrit-slozku', spravce, async () => {
    if (process.platform !== 'win32') throw new StorageError(501, 'Otevření složky je dostupné ve Windows.');
    await new Promise<void>((resolve, reject) => {
      const child = spawn('explorer.exe', [DATA_DIR], { detached: true, stdio: 'ignore' });
      child.once('error', reject);
      child.once('spawn', () => { child.unref(); resolve(); });
    });
    return { ok: true };
  });
};
