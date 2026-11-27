import { randomBytes } from 'node:crypto';
import { readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { ExportNahled, ZapisVysledek } from '../../shared/api.js';
import { FirmwareConfig } from '../../shared/schema.js';
import { firmwareSecrets, generateConfigH, sketchOverrides } from '../export/configh.js';
import { appendHistory } from '../history.js';
import { APP_DIR } from '../paths.js';
import { jeTechnik, requireTechnik, sluzbaRelace } from '../relace.js';
import { readSecrets } from '../secrets.js';
import { writeAtomic } from '../storage/atomic.js';
import { storage, StorageError, type YamlStorage } from '../storage/index.js';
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
  try { return readFileSync(file); } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}

function saveFirmware(target: string, text: string, previous: Buffer | null): ZapisVysledek {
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
  writeAtomic(target, text, () => {
    const current = readExisting(target);
    if (previous ? !current?.equals(previous) : current !== null) {
      throw new StorageError(409, 'Soubor config.h se mezitím změnil. Zkuste zápis znovu.');
    }
  });
  return { ok: true, cesta: target, zaloha: backup };
}

/**
 * Odkaz <a href download> neumí poslat hlavičku relace. Náhled exportu proto technikovi dá lístek
 * v cookie (HttpOnly, SameSite=Strict, jen cesta config.h jednoho zařízení). Platí chvíli a jen dokud platí relace.
 */
const LISTEK = 'hugo_config';
const PLATNOST_LISTKU_S = 15 * 60;

export const exportRoutes: FastifyPluginAsync<{ store?: YamlStorage }> = async (app, volby) => {
  const store = volby.store ?? storage;
  const listky = new Map<string, { id: string; token: string; platiDo: number }>();

  function platnyListek(request: FastifyRequest): boolean {
    const relace = sluzbaRelace();
    if (!relace) return false;
    const id = (request.params as { id: string }).id;
    return (request.headers.cookie ?? '').split(';').some((cast) => {
      const [nazev, hodnota] = cast.trim().split('=');
      const l = nazev === LISTEK ? listky.get(hodnota) : undefined;
      return !!l && l.id === id && l.platiDo > relace.ted() && relace.over(l.token)?.role === 'technik';
    });
  }

  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
    // export obsahuje klíče a hesla: jen technik (u stažení stačí lístek)
    if (request.routeOptions.url?.endsWith('/config.h') && !jeTechnik(request) && platnyListek(request)) return undefined;
    return requireTechnik(request, reply);
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/export', async (request, reply): Promise<ExportNahled> => {
    const { device, settings, secrets, target, folderExists, template } = configContext(store, request.params.id);
    const relace = sluzbaRelace()!;
    for (const [k, l] of listky) if (l.platiDo <= relace.ted()) listky.delete(k);
    const listek = randomBytes(24).toString('hex');
    listky.set(listek, { id: device.id, token: String(request.headers['x-hugo-relace']), platiDo: relace.ted() + PLATNOST_LISTKU_S * 1000 });
    reply.header('Set-Cookie', `${LISTEK}=${listek}; Path=/api/zarizeni/${device.id}/config.h; HttpOnly; SameSite=Strict; Max-Age=${PLATNOST_LISTKU_S}`);
    return {
      nahled: generateConfigH(device, settings, secrets, { mask: true, template }),
      chybejiciTajne: firmwareSecrets(device, settings, secrets).missing,
      prepsanaPole: sketchOverrides(device),
      cilovaCesta: target,
      cilExistuje: folderExists,
    };
  });

  app.get<{ Params: { id: string }; Querystring: { stahnout?: string } }>('/api/zarizeni/:id/config.h', async ({ params, query }, reply) => {
    const { device, settings, secrets, template } = configContext(store, params.id);
    reply.type('text/plain; charset=utf-8').header('X-Content-Type-Options', 'nosniff');
    const download = query.stahnout === '1';
    if (download) reply.header('Content-Disposition', 'attachment; filename="config.h"');
    return generateConfigH(device, settings, secrets, { mask: !download, template });
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/config', async ({ params }) =>
    FirmwareConfig.parse(store.requireDevice(params.id)));

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/zapsat-firmware', async ({ params }) => {
    const { device, settings, secrets, target, folderExists, previous, template } = configContext(store, params.id);
    if (!folderExists) throw new StorageError(404, 'Složka se sketchem nebyla nalezena. Zkontrolujte cestu v Nastavení.');
    const result = saveFirmware(target, generateConfigH(device, settings, secrets, { mask: false, template }), previous);
    appendHistory([{ zarizeni: device.id, pole: 'config.h', stara: '', nova: 'Zapsáno do firmwaru' }]);
    return result;
  });
};
