import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import { RYCHLOST_KROK, RYCHLOST_MAX, RYCHLOST_MIN, VOICE_ID_VZOR, ZKOUSKA_NA_MEDVIDKOVI } from '../../shared/hlas.js';
import { efektivniHlas } from '../../shared/protokol.js';
import { MEDVIDEK_ODPOJEN, type Link, link as defaultLink } from '../link/index.js';
import { navstevy } from '../vysetreni/hooks.js';
import { overitNavstevu, pouzeNavsteva } from '../vysetreni/prikazy.js';
import { produkce } from '../podminky.js';
import { DATA_DIR } from '../paths.js';
import { getSecret } from '../secrets.js';
import { StorageError, storage, validBody, type YamlStorage } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from '../routes/stav.js';
import { overitZapisNastaveni, ZMENA_NASTAVENI } from '../routes/nastaveni.js';
import { HlasChyba, HlasovaSluzba } from './sluzba.js';

interface HlasRoutesVolby {
  store: YamlStorage;
  link: Link;
  dataDir: string;
  apiKey: () => string;
  fetch: typeof fetch;
  now: () => number;
}

const ZmenaHlasuOddeleni = z.object({
  oddeleni: z.string().trim().min(1, 'Vyberte oddělení.').max(80, 'Název oddělení je příliš dlouhý.'),
  voice_id: z.string().regex(VOICE_ID_VZOR, 'Vyberte platný hlas z ElevenLabs.'),
  rychlost: z.number().min(RYCHLOST_MIN, `Nejméně ${RYCHLOST_MIN}.`).max(RYCHLOST_MAX, `Nejvýše ${RYCHLOST_MAX}.`)
    .refine((v) => Math.abs((v - RYCHLOST_MIN) / RYCHLOST_KROK - Math.round((v - RYCHLOST_MIN) / RYCHLOST_KROK)) < 1e-6, 'Rychlost měňte po 0,05.'),
}).strict();

function odpovedChyby(error: unknown, reply: FastifyReply): unknown {
  if (error instanceof HlasChyba) {
    if (error.retryAfterSeconds) reply.header('Retry-After', String(error.retryAfterSeconds));
    return reply.code(error.statusCode).send({ chyba: error.message });
  }
  return sendApiError(error, reply);
}

/** Hlasové cesty. Testy mohou dodat vlastní úložiště, fetch a klíč bez reálného přístupu k ElevenLabs. */
export const hlasRoutes: FastifyPluginAsync<Partial<HlasRoutesVolby>> = async (app, volby) => {
  const store = volby.store ?? storage;
  const link = volby.link ?? defaultLink;
  const hlas = new HlasovaSluzba({
    dataDir: volby.dataDir ?? DATA_DIR,
    apiKey: volby.apiKey ?? (() => getSecret('ELEVENLABS_API_KEY')),
    fetch: volby.fetch,
    now: volby.now,
  });

  app.setErrorHandler((error, _request, reply) => odpovedChyby(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  app.get('/api/hlasy', { onRequest: requireSpravce }, async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
    try { return await hlas.seznam(); }
    catch (error) { return odpovedChyby(error, reply); }
  });

  app.put('/api/nastaveni/hlas-oddeleni', { onRequest: requireSpravce }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const ulozene = store.patchSettings((nyni) => {
      overitZapisNastaveni(request, nyni, ['hlas_oddeleni']);
      const { oddeleni, voice_id, rychlost } = validBody(ZmenaHlasuOddeleni, request.body);
      if (!nyni.oddeleni.includes(oddeleni)) throw new StorageError(409, ZMENA_NASTAVENI);
      return { hlas_oddeleni: { ...nyni.hlas_oddeleni, [oddeleni]: { voice_id, rychlost } } };
    });
    zaznamenatCinnost(request, { akce: 'hlas_zmenen', popis: 'Změněn výchozí hlas oddělení' });
    return ulozene;
  });

  app.get<{ Params: { id: string } }>('/api/zarizeni/:id/hlas-stav', { onRequest: requireUzivatel }, async (request, reply) => {
    hlas.kontrolovatStav(request.ip);
    store.reload();
    const zarizeni = store.getDevice(request.params.id);
    if (!zarizeni) throw new StorageError(404, 'Zařízení nebylo nalezeno.');
    if (!vidiOddeleni(request.uzivatel!, zarizeni.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    reply.header('Cache-Control', 'no-store');
    const hlasId = efektivniHlas(zarizeni, store.getSettings()).hlas;
    const info = await hlas.hlasInfo(hlasId);
    return { hlasChybi: info.existuje === null ? null : !info.existuje, hlasNazev: info.jmeno };
  });

  app.get<{ Params: { voiceId: string } }>('/api/hlasy/:voiceId/ukazka-cs', { onRequest: requireUzivatel }, async (request, reply) => {
    const { voiceId } = request.params;
    if (!VOICE_ID_VZOR.test(voiceId)) throw new StorageError(400, 'ID hlasu má neplatný formát.');
    store.reload();
    const settings = store.getSettings();
    const uzivatel = request.uzivatel!;
    if (uzivatel.role !== 'spravce') {
      const pouzivaOddeleni = store.getSnapshot().zarizeni.some((zarizeni) =>
        vidiOddeleni(uzivatel, zarizeni.oddeleni) && efektivniHlas(zarizeni, settings).hlas === voiceId);
      if (!pouzivaOddeleni) throw new StorageError(403, BEZ_OPRAVNENI);
    }
    try {
      const data = await hlas.ukazkaCs(voiceId, request.ip);
      reply.header('Content-Type', 'audio/mpeg').header('Cache-Control', 'private, max-age=3600');
      return reply.send(data);
    } catch (error) { return odpovedChyby(error, reply); }
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/zkusit-hlas', { onRequest: requireUzivatel }, async (request) => {
    store.reload();
    const zarizeni = store.getDevice(request.params.id);
    if (!zarizeni) throw new StorageError(404, 'Zařízení nebylo nalezeno.');
    if (!vidiOddeleni(request.uzivatel!, zarizeni.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    overitNavstevu(navstevy.aktivni(zarizeni.id)?.id, pouzeNavsteva(request.body));
    const spojeni = link.spojeni(zarizeni.id);
    if (!link.pripojeno(zarizeni.id)) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    if (spojeni?.nepotvrzeno || spojeni?.v_rozhovoru || (produkce() && spojeni?.stav !== 'klid')) {
      throw new StorageError(409, 'Před zkouškou hlasu počkejte, až bude medvídek v klidu.');
    }
    hlas.kontrolovatZkousku(zarizeni.id);
    const vysledek = await link.prikaz(zarizeni.id, { prikaz: 'rict', text: ZKOUSKA_NA_MEDVIDKOVI, hlas: 'hugo' });
    zaznamenatCinnost(request, {
      akce: 'hlas_zkouska',
      popis: `${zarizeni.nazev}: vyzkoušen hlas Huga${vysledek.ok ? '' : ' (nepotvrzeno)'}`,
      zarizeni: zarizeni.id,
    });
    return vysledek;
  });
};
