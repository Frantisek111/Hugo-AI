import {
  closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readSync, realpathSync, statSync, writeFileSync,
  type BigIntStats,
} from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { ExportNahled, ZapisVysledek } from '../../shared/api.js';
import { wifiProExport } from '../../shared/wifi.js';
import { firmwareConfig, firmwareSecrets, generateConfigH, safeForBackup, sketchOverrides } from '../export/configh.js';
import { NahledyExportu, neplatnyNahled, otisk } from '../export/nahled.js';
import { appendHistory } from '../history.js';
import { APP_DIR } from '../paths.js';
import { produkce } from '../podminky.js';
import { readSecrets } from '../secrets.js';
import { writeAtomic } from '../storage/atomic.js';
import { storage, StorageError, type YamlStorage } from '../storage/index.js';
import { requireSpravce, zaznamenatCinnost, zaznamenatPovinne } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

const MAX_CONFIG_BYTES = 1024 * 1024;
const FILE_CHANGED = 'Soubor config.h se mezitím změnil. Obnovte náhled a zkontrolujte nastavení.';

function configContext(store: YamlStorage, id: string) {
  // I samostatný maskovaný config.h musí zachytit změnu dřív než hlídač YAML.
  store.reload();
  if (store.getSnapshot().chybySouboru.length) throw neplatnyNahled();
  const device = store.requireDevice(id);
  const settings = store.getSettings();
  const wifi = wifiProExport(device.wifi_profil, settings.wifi_profily);
  if (wifi.stav === 'chybi' || wifi.stav === 'kolize') {
    throw new StorageError(409, 'Zkontrolujte profil Wi-Fi v Nastavení. Vyberte jednoznačný profil s názvem sítě nebo provoz bez Wi-Fi.');
  }
  const secrets = readSecrets();
  const folder = path.resolve(APP_DIR, secrets.FIRMWARE_DIR || settings.firmware_slozka);
  const target = path.join(folder, 'config.h');
  const folderExists = statSync(folder, { throwIfNoEntry: false })?.isDirectory() ?? false;
  const previous = folderExists ? readExisting(target) : null;
  return { device, settings, secrets, target, folderExists, previous, template: previous?.toString('utf8') };
}

function pripravitExport(store: YamlStorage, id: string) {
  const context = configContext(store, id);
  const { device, settings, secrets, target, folderExists, previous, template } = context;
  const obsah = generateConfigH(device, settings, secrets, { mask: false, template });
  if (produkce() && Buffer.byteLength(obsah) > MAX_CONFIG_BYTES) {
    throw new StorageError(409, 'Výsledný soubor config.h přesahuje 1 MiB. Zkontrolujte nastavení firmwaru.');
  }
  const tajne = firmwareSecrets(device, settings, secrets);
  const vstupy = otisk(JSON.stringify([
    device, settings.wifi_profily, settings.brana, settings.firmware_slozka, produkce(),
    secrets.FIRMWARE_DIR, secrets.HUGO_AI_ALLOWED, tajne, target,
    folderExists ? realpathSync.native(path.dirname(target)) : null,
    previous === null ? null : otisk(previous), otisk(obsah),
  ]));
  return { ...context, obsah, tajne, vstupy };
}

function sameFile(original: BigIntStats, current: BigIntStats | undefined) {
  return current?.isFile() && current.nlink === 1n && current.dev === original.dev && current.ino === original.ino
    && current.size === original.size && current.ctimeNs === original.ctimeNs && current.mtimeNs === original.mtimeNs;
}

function readExisting(file: string): Buffer | null {
  if (!produkce()) {
    try { return readFileSync(file); } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }

  const original = lstatSync(file, { bigint: true, throwIfNoEntry: false });
  if (!original) return null;
  if (!original.isFile()) throw new StorageError(409, 'Cíl config.h musí být běžný soubor bez symbolického odkazu.');
  if (original.nlink !== 1n) {
    throw new StorageError(409, 'Soubor config.h má více pevných odkazů. Použijte samostatný soubor v chráněné složce.');
  }
  if (original.size > BigInt(MAX_CONFIG_BYTES)) {
    throw new StorageError(409, 'Soubor config.h přesahuje 1 MiB. Zkontrolujte soubor a cestu ke složce firmwaru.');
  }

  // I při změně cesty nebo růstu souboru čteme jen ověřený počet bajtů ze stejného souboru.
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = constants;
  const fd = openSync(file, O_RDONLY | (O_NOFOLLOW ?? 0) | (O_NONBLOCK ?? 0));
  try {
    if (!sameFile(original, fstatSync(fd, { bigint: true }))) throw new StorageError(409, FILE_CHANGED);
    const data = Buffer.alloc(Number(original.size));
    let offset = 0;
    while (offset < data.length) {
      const count = readSync(fd, data, offset, data.length - offset, offset);
      if (!count) throw new StorageError(409, FILE_CHANGED);
      offset += count;
    }
    if (!sameFile(original, fstatSync(fd, { bigint: true }))
      || !sameFile(original, lstatSync(file, { bigint: true, throwIfNoEntry: false }))) {
      throw new StorageError(409, FILE_CHANGED);
    }
    return data;
  } finally { closeSync(fd); }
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
      throw new StorageError(409, FILE_CHANGED);
    }
  });
  return { ok: true, cesta: target, zaloha: backup };
}

/** Export obsahuje klíče a hesla: jen správce. Odkaz <a href download> pošle cookie relace sám. */
export const exportRoutes: FastifyPluginAsync<{ store?: YamlStorage }> = async (app, volby) => {
  const store = volby.store ?? storage;
  const nahledy = new NahledyExportu();

  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));

  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireSpravce);
  app.addHook('onRequest', async (request, reply) => {
    // Fastify jinak použije obsluhu GET i pro HEAD.
    if (request.method === 'HEAD' && request.routeOptions.url !== '/api/zarizeni/:id/config') {
      return reply.header('Allow', 'GET').code(405).send();
    }
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/export', async (request): Promise<ExportNahled> => {
    const { device, settings, secrets, target, folderExists, template, tajne, vstupy } = pripravitExport(store, request.params.id);
    return {
      cil: { id: device.id, wifi_profil: device.wifi_profil, ssid: tajne.ssid },
      nahled: generateConfigH(device, settings, secrets, { mask: true, template }),
      revize_exportu: nahledy.vydat(request, request.params.id, vstupy),
      sluzbyPovoleny: !produkce() || secrets.HUGO_AI_ALLOWED === '1',
      chybejiciTajne: tajne.missing,
      prepsanaPole: sketchOverrides(device),
      cilovaCesta: target,
      cilExistuje: folderExists,
    };
  });

  app.get<{ Params: { id: string }; Querystring: { stahnout?: string; revize_exportu?: string } }>('/api/zarizeni/:id/config.h', async (request, reply) => {
    const { params, query } = request;
    reply.header('X-Content-Type-Options', 'nosniff');
    if (query.stahnout === '1') {
      const { device, obsah } = nahledy.overit(request, params.id, query.revize_exportu, () => pripravitExport(store, params.id));
      zaznamenatPovinne(request, { akce: 'nastaveni_zmeneno', popis: 'Povoleno stažení config.h s klíči', zarizeni: device.id });
      reply.header('Content-Disposition', 'attachment; filename="config.h"').type('text/plain; charset=utf-8');
      return obsah;
    }
    const { device, settings, secrets, template } = configContext(store, params.id);
    reply.type('text/plain; charset=utf-8');
    return generateConfigH(device, settings, secrets, { mask: true, template });
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/config', async ({ params }) =>
    firmwareConfig(store.requireDevice(params.id)));

  app.post<{ Params: { id: string }; Body: { revize_exportu?: string } }>('/api/zarizeni/:id/zapsat-firmware', async (request) => {
    const { id } = request.params;
    const { device, target, folderExists, previous, obsah } = nahledy.overit(
      request, id, request.body?.revize_exportu, () => pripravitExport(store, id),
    );
    if (!folderExists) throw new StorageError(404, 'Složka se sketchem nebyla nalezena. Zkontrolujte cestu v Nastavení.');
    const result = saveFirmware(target, obsah, previous);
    appendHistory([{ zarizeni: device.id, pole: 'config.h', stara: '', nova: 'Zapsáno do firmwaru' }]);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: 'Zapsán config.h do firmwaru', zarizeni: device.id });
    return result;
  });
};
