import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { ExportNahled, ZapisVysledek } from '../../shared/api.js';
import { FirmwareConfig } from '../../shared/schema.js';
import { firmwareSecrets, generateConfigH, sketchOverrides } from '../export/configh.js';
import { appendHistory } from '../history.js';
import { APP_DIR } from '../paths.js';
import { readSecrets } from '../secrets.js';
import { writeAtomic } from '../storage/atomic.js';
import { getSettings, storage, StorageError } from '../storage/index.js';
import { requireLocalRequest, sendApiError } from './stav.js';

function configContext(id: string) {
  const device = storage.requireDevice(id);
  const settings = getSettings();
  const secrets = readSecrets();
  const folder = path.resolve(APP_DIR, secrets.FIRMWARE_DIR || settings.firmware_slozka);
  const target = path.join(folder, 'config.h');
  const folderExists = statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false;
  return { device, settings, secrets, target, folderExists };
}

function readExisting(file: string): Buffer | null {
  try { return readFileSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function saveFirmware(target: string, text: string): ZapisVysledek {
  const previous = readExisting(target);
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const backup = previous ? `${target}.bak-${stamp}` : null;
  if (backup && previous) {
    try { writeFileSync(backup, previous, { flag: 'wx', mode: 0o600 }); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new StorageError(409, 'Záloha pro tento čas už existuje. Počkejte sekundu a zkuste to znovu.');
      }
      throw error;
    }
  }
  const output = previous?.includes('\r\n') ? text.replace(/\r?\n/g, '\r\n') : text;
  writeAtomic(target, output, () => {
    const current = readExisting(target);
    if (previous ? !current?.equals(previous) : current !== null) {
      throw new StorageError(409, 'Soubor config.h se mezitím změnil. Zkuste zápis znovu.');
    }
  });
  return { ok: true, cesta: target, zaloha: backup };
}

export const exportRoutes: FastifyPluginAsync = async (app) => {
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/export', async ({ params }): Promise<ExportNahled> => {
    const { device, settings, secrets, target, folderExists } = configContext(params.id);
    return {
      nahled: generateConfigH(device, settings, secrets, { mask: true }),
      chybejiciTajne: firmwareSecrets(device, settings, secrets).missing,
      prepsanaPole: sketchOverrides(device),
      cilovaCesta: target,
      cilExistuje: folderExists,
    };
  });

  app.get<{ Params: { id: string }; Querystring: { stahnout?: string } }>('/api/zarizeni/:id/config.h', async ({ params, query }, reply) => {
    const { device, settings, secrets } = configContext(params.id);
    reply.type('text/plain; charset=utf-8').header('X-Content-Type-Options', 'nosniff');
    const download = query.stahnout === '1';
    if (download) reply.header('Content-Disposition', 'attachment; filename="config.h"');
    return generateConfigH(device, settings, secrets, { mask: !download });
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/config', async ({ params }) =>
    FirmwareConfig.parse(storage.requireDevice(params.id)));

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/zapsat-firmware', async ({ params }) => {
    const { device, settings, secrets, target, folderExists } = configContext(params.id);
    if (!folderExists) throw new StorageError(404, 'Složka se sketchem nebyla nalezena. Zkontrolujte cestu v Nastavení.');
    const result = saveFirmware(target, generateConfigH(device, settings, secrets, { mask: false }));
    appendHistory([{ zarizeni: device.id, pole: 'config.h', stara: '', nova: 'Zapsáno do firmwaru' }]);
    return result;
  });
};
