import type { FastifyPluginAsync } from 'fastify';
import type { Dnes, DnesKarta, PasOddeleni, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import { nastavZdrojeSouhrnu, souhrny } from '../ai/souhrn.js';
import { denUdalosti, statistiky } from '../statistiky.js';
import { getSnapshot, storage, StorageError } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiOddeleni, vidiUpozorneni } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export type DnesRouteOptions = {
  getUpozorneni: () => Upozorneni[];
  nactiPrepis: (id: string) => readonly UlozenaUdalost[];
};

/**
 * Pás pro sestru jen z jejích oddělení. Denní statistiky jsou anonymní a bez oddělení,
 * proto se počítá z přepisů zařízení, která vidí.
 */
function pasZ(prepisy: (readonly UlozenaUdalost[])[], upozorneni: Upozorneni[]): PasOddeleni {
  const udalosti = prepisy.flat();
  const pocty = { info: 0, dulezite: 0, nalehave: 0 };
  for (const u of upozorneni) pocty[u.uroven]++;
  const odezvy = udalosti.flatMap((u) => {
    if (u.typ !== 'replika' || u.kdo !== 'hugo') return [];
    const casy = [u.stt_ms, u.claude_ms, u.tts_first_ms];
    return casy.some((c) => c !== undefined) ? [casy.reduce<number>((soucet, c) => soucet + (c ?? 0), 0)] : [];
  });
  return {
    deti: prepisy.filter((p) => p.some((u) => u.typ === 'rozhovor_start')).length,
    celkovy_cas_s: udalosti.reduce((soucet, u) => soucet + (u.typ === 'rozhovor_konec' ? u.delka_s : 0), 0),
    upozorneni: pocty,
    prumerna_odezva_ms: odezvy.length ? Math.round(odezvy.reduce((a, b) => a + b, 0) / odezvy.length) : null,
  };
}

export const dnesRoutes: FastifyPluginAsync<DnesRouteOptions> = async (app, options) => {
  nastavZdrojeSouhrnu(options.getUpozorneni, options.nactiPrepis);
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireUzivatel);

  app.get('/api/dnes', async (request): Promise<Dnes> => {
    const u = request.uzivatel!;
    const den = denUdalosti();
    const zarizeni = getSnapshot().zarizeni;
    const oddeleni = new Map(zarizeni.map((d) => [d.id, d.oddeleni]));
    const alerts = options.getUpozorneni()
      .filter((alert) => denUdalosti(alert.cas) === den && vidiUpozorneni(u, alert, oddeleni.get(alert.zarizeni)));
    const prepisy: (readonly UlozenaUdalost[])[] = [];
    const karty = zarizeni.filter((d) => vidiOddeleni(u, d.oddeleni)).flatMap((device): DnesKarta[] => {
      const { id, nazev, umisteni, oddeleni, CHILD_NAME, CHILD_AGE, PROCEDURE } = device;
      const transcript = souhrny.transcript(id, den);
      prepisy.push(transcript);
      const repliky = transcript.filter((event) => event.typ === 'replika').length;
      const upozorneni = alerts.filter((alert) => alert.zarizeni === id);
      if (!repliky && !upozorneni.length && !transcript.some((event) => event.typ === 'rozhovor_start' || event.typ === 'rozhovor_konec')) return [];
      return [{
        zarizeni: id, nazev, umisteni, oddeleni, dite: { jmeno: CHILD_NAME, vek: CHILD_AGE, procedura: PROCEDURE },
        ...souhrny.state(id, den, repliky > 0), repliky, upozorneni,
      }];
    });
    return { den, pas: u.role === 'spravce' ? statistiky.pas(den) : pasZ(prepisy, alerts), karty };
  });

  app.post<{ Params: { id: string } }>('/api/dnes/:id/pregenerovat', async ({ params, uzivatel }) => {
    if (!vidiOddeleni(uzivatel!, storage.requireDevice(params.id).oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    return souhrny.refresh(params.id);
  });
};
