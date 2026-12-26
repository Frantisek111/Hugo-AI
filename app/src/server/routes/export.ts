import { lstatSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { ExportNahled, ZapisVysledek } from '../../shared/api.js';
import { firmwareConfig, firmwareSecrets, generateConfigH, safeForBackup, sketchOverrides } from '../export/configh.js';
import { appendHistory } from '../history.js';
import { APP_DIR } from '../paths.js';
import { produkce } from '../podminky.js';
import { readSecrets } from '../secrets.js';
import { writeAtomic } from '../storage/atomic.js';
import { storage, StorageError, type YamlStorage } from '../storage/index.js';
import { requireSpravce, zaznamenatCinnost } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

function configContext(store: YamlStorage, id: string) {
  const device = store.requireDevice(id);
  const settings = store.getSettings();
  const secrets = readSecrets();
  const folder = path.resolve(APP_DIR, secrets.FIRMWARE_DIR || settings.firmware_slozka);
  const target = path.join(folder, 'config.h');
  const folderExists = statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false;
  const previous = folderExists ? readExisting(target) : null;
  return { device, settings, secrets, target, folderExists, previous, template: previous?.toString('utf8') };
}

function readExisting(file: string): Buffer | null {
  if (produkce()) {
    const info = lstatSync(file, { throwIfNoEntry: false });
    if (!info) return null;
    if (!info.isFile()) throw new StorageError(409, 'Cíl config.h musí být běžný soubor bez symbolického odkazu.');
  }
  try { return readFileSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function saveFirmware(target: string, text: string, previous: Buffer | null): ZapisVysledek {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
  const backup = previous ? `${target}.bak-${stamp}` : null;
  if (backup && previous) {
    if (produkce() && !safeForBackup(previous.toString('utf8'))) {
      throw new StorageError(409, 'Obsah původního config.h nelze bezpečně zálohovat. Přesuňte ho do chráněného úložiště a zápis opakujte.');
    }
    try { writeFileSync(backup, previous, { flag: 'wx', mode: 0o600 }); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new StorageError(409, 'Záloha pro tento čas už existuje. Počkejte sekundu a zkuste to znovu.');
      }
      throw error;
    }
  }
  writeAtomic(target, text, () => {
    const current = readExisting(target);
    if (previous ? !current?.equals(previous) : current !== null) {
      throw new StorageError(409, 'Soubor config.h se mezitím změnil. Zkuste zápis znovu.');
    }
  });
  return { ok: true, cesta: target, zaloha: backup };
}

/** Export obsahuje klíče a hesla: jen správce. Odkaz <a href download> pošle cookie relace sám. */
export const exportRoutes: FastifyPluginAsync<{ store?: YamlStorage }> = async (app, volby) => {
  const store = volby.store ?? storage;

  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireSpravce);

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/export', async (request): Promise<ExportNahled> => {
    const { device, settings, secrets, target, folderExists, template } = configContext(store, request.params.id);
    return {
      nahled: generateConfigH(device, settings, secrets, { mask: true, template }),
      chybejiciTajne: firmwareSecrets(device, settings, secrets).missing,
      prepsanaPole: sketchOverrides(device),
      cilovaCesta: target,
      cilExistuje: folderExists,
    };
  });

  app.get<{ Params: { id: string }; Querystring: { stahnout?: string } }>('/api/zarizeni/:id/config.h', async (request, reply) => {
    const { params, query } = request;
    const { device, settings, secrets, template } = configContext(store, params.id);
    reply.type('text/plain; charset=utf-8').header('X-Content-Type-Options', 'nosniff');
    const download = query.stahnout === '1';
    if (download) {
      reply.header('Content-Disposition', 'attachment; filename="config.h"');
      zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: 'Stažen config.h s klíči', zarizeni: device.id });
    }
    return generateConfigH(device, settings, secrets, { mask: !download, template });
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/config', async ({ params }) =>
    firmwareConfig(store.requireDevice(params.id)));

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/zapsat-firmware', async (request) => {
    const { params } = request;
    const { device, settings, secrets, target, folderExists, previous, template } = configContext(store, params.id);
    if (!folderExists) throw new StorageError(404, 'Složka se sketchem nebyla nalezena. Zkontrolujte cestu v Nastavení.');
    const result = saveFirmware(target, generateConfigH(device, settings, secrets, { mask: false, template }), previous);
    appendHistory([{ zarizeni: device.id, pole: 'config.h', stara: '', nova: 'Zapsáno do firmwaru' }]);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: 'Zapsán config.h do firmwaru', zarizeni: device.id });
    return result;
  });
};
