/**
 * Diagnostika medvídka jen ze skutečných údajů: živé spojení a uložené rozhovory (retence).
 * Co nevíme, je null (UI ukáže „—").
 */
import type { FastifyPluginAsync } from 'fastify';
import type { Diagnostika } from '../../shared/api.js';
import type { UlozenaUdalost } from '../../shared/udalosti.js';
import { denZ } from '../events/soubory.js';
import { verejnaChyba } from '../link/diagnostika.js';
import type { Link } from '../link/index.js';
import { StorageError, type YamlStorage } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiOddeleni } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

const MAX_CHYB = 10;

export interface VolbyDiagnostiky {
  store: Pick<YamlStorage, 'requireDevice'>;
  link: Pick<Link, 'spojeni'>;
  nactiPrepis: (id: string) => UlozenaUdalost[];
  /** poslední kontakt i z doby před spuštěním serveru, "" když není */
  naposledy: (id: string) => string;
  now?: () => number;
}

export const diagnostikaRoutes: FastifyPluginAsync<VolbyDiagnostiky> = async (app, volby) => {
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.addHook('onRequest', requireUzivatel);

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/diagnostika', async (request, reply): Promise<Diagnostika> => {
    reply.header('Cache-Control', 'no-store');
    const { params } = request;
    const zarizeni = volby.store.requireDevice(params.id);
    if (!vidiOddeleni(request.uzivatel!, zarizeni.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    const spojeni = volby.link.spojeni(params.id);
    const zive = spojeni?.pripojeno ? spojeni : undefined;
    const prepis = volby.nactiPrepis(params.id);
    const dnes = denZ((volby.now ?? Date.now)());

    const odezvy = prepis.flatMap((u) => {
      if (u.typ !== 'replika' || u.kdo !== 'hugo') return [];
      const casy = [u.stt_ms, u.claude_ms, u.tts_first_ms];
      return casy.some((c) => c !== undefined) ? [casy.reduce<number>((soucet, c) => soucet + (c ?? 0), 0)] : [];
    });
    const restart = zive?.uptime_s != null && zive.posledni_kontakt
      ? new Date(Date.parse(zive.posledni_kontakt) - zive.uptime_s * 1000).toISOString()
      : null;

    const posledni_chyby: Diagnostika['posledni_chyby'] = [];
    for (let i = prepis.length - 1; i >= 0 && posledni_chyby.length < MAX_CHYB; i--) {
      const u = prepis[i];
      if (u.typ === 'chyba') posledni_chyby.push({ cas: u.cas, zprava: verejnaChyba(u.faze).zprava });
    }

    return {
      firmware_verze: spojeni?.fw || zarizeni.firmware_verze || null,
      pripojeno: !!zive,
      posledni_kontakt: spojeni?.posledni_kontakt ?? (volby.naposledy(params.id) || null),
      posledni_restart: restart,
      wifi_signal_dbm: zive?.rssi ?? null,
      ram_kb: zive?.ram_kb ?? null,
      prumerna_odezva_ms: odezvy.length ? Math.round(odezvy.reduce((a, b) => a + b, 0) / odezvy.length) : null,
      rozhovoru_dnes: prepis.filter((u) => u.typ === 'rozhovor_start' && denZ(u.cas) === dnes).length,
      posledni_chyby,
    };
  });
};
