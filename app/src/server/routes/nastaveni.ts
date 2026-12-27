import { spawn } from 'node:child_process';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { TajnyKlic, type Settings } from '../../shared/schema.js';
import { appendHistory, readHistory } from '../history.js';
import { DATA_DIR } from '../paths.js';
import { profilyTajnych, readSecrets, stavTajne, writeSecret, zachovanaHesla, ZmenaTajnych } from '../secrets.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { souhlasiRevize } from '../storage/revizeNastaveni.js';
import {
  BEZ_OPRAVNENI, NEPRIHLASEN, ZAMCENO, naPocitaciCentra, prihlasenyZPozadavku,
  requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost,
} from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export const ZMENA_NASTAVENI = 'Nastavení se mezitím změnilo. Zkontrolujte aktuální hodnoty.';
const ZMENA_TAJNYCH = 'Uložená hodnota nebo profil Wi-Fi se změnily. Zkontrolujte aktuální stav.';

function overitSpravce(request: FastifyRequest): void {
  const p = prihlasenyZPozadavku(request);
  if (!p || p.relace.id !== request.relaceId || p.uzivatel.id !== request.uzivatel?.id) {
    throw new StorageError(401, NEPRIHLASEN);
  }
  if (p.relace.zamceno) throw new StorageError(423, ZAMCENO);
  if (p.uzivatel.role !== 'spravce' || p.uzivatel.musi_zmenit_heslo || !naPocitaciCentra(request)) {
    throw new StorageError(403, BEZ_OPRAVNENI);
  }
}

/** Volat uvnitř patchSettings, když už je načtené tělo i aktuální soubor. */
export function overitZapisNastaveni(request: FastifyRequest, nyni: Settings, pole: string[]): void {
  overitSpravce(request);
  if (!souhlasiRevize(nyni, pole, request.headers['x-hugo-nastaveni'])) throw new StorageError(409, ZMENA_NASTAVENI);
}

function aktualniProfily(request: FastifyRequest, store: YamlStorage) {
  store.reload();
  overitSpravce(request);
  const { nastaveni, chybySouboru } = store.getSnapshot();
  if (chybySouboru.some((e) => e.soubor === 'nastaveni.yaml')) {
    throw new StorageError(409, 'Nejdřív opravte soubor nastaveni.yaml a načtěte nastavení znovu.');
  }
  return profilyTajnych(nastaveni);
}

export const nastaveniRoutes: FastifyPluginAsync<{ store?: YamlStorage }> = async (app, volby) => {
  const store = volby.store ?? storage;
  const spravce = { onRequest: requireSpravce };
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.put('/api/nastaveni', spravce, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const pole = request.body && typeof request.body === 'object' ? Object.keys(request.body) : [];
    const nastaveni = store.patchSettings((nyni) => {
      overitZapisNastaveni(request, nyni, pole);
      return request.body;
    }, (pred, po) => {
      overitSpravce(request);
      if (pole.includes('wifi_profily') && !zachovanaHesla(pred.wifi_profily, po.wifi_profily, readSecrets())) {
        throw new StorageError(409, 'K tomuto profilu Wi-Fi už je uložené heslo. Pro jinou síť zvolte nový název profilu.');
      }
    });
    if (pole.length) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Změněno nastavení: ${pole.join(', ')}` });
    return nastaveni;
  });

  app.get('/api/tajne', spravce, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const profily = aktualniProfily(request, store);
    const secrets = readSecrets();
    return Array.from(profily, ([klic, profil]) => stavTajne(klic, secrets[klic], profil));
  });

  app.put<{ Params: { klic: string } }>('/api/tajne/:klic', spravce, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    overitSpravce(request);
    const { klic } = request.params;
    if (!TajnyKlic.safeParse(klic).success || klic === 'DEVICE_TOKEN') throw new StorageError(404, 'Neznámý klíč.');
    const revize = request.headers['x-hugo-tajne'];
    if (typeof revize !== 'string' || !/^[a-f0-9]{64}$/.test(revize)) throw new StorageError(409, ZMENA_TAJNYCH);
    const { hodnota } = validBody(z.object({
      hodnota: z.string().max(4096, 'Nejvýše 4096 znaků.'),
    }).strict(), request.body);
    const overit = (pred?: string) => {
      const profil = aktualniProfily(request, store).get(klic);
      if (profil === undefined) throw new StorageError(409, ZMENA_TAJNYCH);
      const puvodni = pred ?? readSecrets()[klic] ?? '';
      if (stavTajne(klic, puvodni, profil).revize !== revize) throw new StorageError(409, ZMENA_TAJNYCH);
      return { puvodni, profil };
    };
    const { puvodni, profil } = overit();
    if (puvodni !== hodnota) {
      try {
        if (!writeSecret(klic, hodnota, undefined, overit)) throw new StorageError(400, 'Tuto hodnotu nelze uložit do souboru.');
      } catch (e) {
        if (e instanceof ZmenaTajnych) throw new StorageError(409, ZMENA_TAJNYCH);
        throw e;
      }
      zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: profil ? 'Změněno heslo k Wi-Fi' : 'Změněn klíč služby' });
      try {
        appendHistory([{ zarizeni: 'nastaveni', pole: profil ? 'wifi_profily' : klic, stara: '***', nova: '***' }]);
      } finally {
        store.notifyChange();
      }
    }
    return stavTajne(klic, hodnota, profil);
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
