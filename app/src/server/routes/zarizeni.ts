/**
 * Zařízení: úpravy, „Vydat dítěti" / „Vrátit" / jednoduché příkazy a paměť (viz shared/api.ts).
 * Úkony sestry jdou bez přihlášení z místní aplikace; technické úkony vyžadují relaci technika.
 */
import { isDeepStrictEqual } from 'node:util';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { FIELDS } from '../../shared/fields.js';
import { Device, DevicePatch, Procedura } from '../../shared/schema.js';
import type { PrikazVysledek } from '../../shared/udalosti.js';
import { faze2 as hackyFaze2 } from '../events/hooks.js';
import { link as spojka, type Link, type PrikazBezId } from '../link/index.js';
import { JEN_TECHNIK, jeTechnik, requireTechnik } from '../relace.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { requireLocalRequest, sendApiError } from './stav.js';

/** Co smí v PUT měnit sestra: záložky „Údaje o medvídkovi" a „Dítě a vyšetření", hlasitost a paměť. */
const PRO_SESTRU = new Set<string>([
  ...FIELDS.filter((f) => f.zalozka === 'zarizeni' || f.zalozka === 'dite').map((f) => f.klic),
  'DEFAULT_VOLUME', 'pamet',
]);

const Vydani = z.object({
  jmeno: z.string().trim().max(40, 'Nejvýše 40 znaků.'),
  vek: Device.shape.CHILD_AGE,
  vysetreni: Procedura,
  umisteni: z.string().trim().max(80, 'Nejvýše 80 znaků.').optional(),
  zacit: z.boolean(),
}).strict();

const Prikaz = z.discriminatedUnion('prikaz', [
  z.object({ prikaz: z.enum(['najit', 'zacit', 'ukoncit', 'restart']) }).strict(),
  z.object({ prikaz: z.literal('hlasitost'), hodnota: z.number().int().min(0, 'Nejméně 0.').max(100, 'Nejvýše 100.') }).strict(),
]);

const BEZ_DITETE = { CHILD_NAME: '', CHILD_AGE: '', pamet: [] as string[] };
const OFFLINE = 'Medvídek je offline.';

export interface ZavislostiZarizeni {
  store: YamlStorage;
  link: Link;
  faze2: Pick<typeof hackyFaze2, 'noveDite' | 'smazano'>;
}

export const zarizeniRoutes: FastifyPluginAsync<Partial<ZavislostiZarizeni>> = async (app, volby) => {
  const store = volby.store ?? storage;
  const link = volby.link ?? spojka;
  const faze2 = volby.faze2 ?? hackyFaze2;

  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request) => requireLocalRequest(request));

  /** Offline nebo bez potvrzení: změna je uložená a link příkaz pošle později, proto ok + odlozeno. */
  function odlozene(id: string, v: PrikazVysledek): PrikazVysledek {
    if (v.ok) return { ok: true, zprava: v.zprava, odlozeno: false };
    const spojeni = link.spojeni(id);
    const zprava = !spojeni ? 'Medvídek není spárovaný. Údaje jsou uložené.'
      : spojeni.pripojeno ? 'Medvídek zatím nepotvrdil. Pošleme mu příkaz znovu, nejpozději po připojení.'
        : 'Medvídek je offline. Údaje jsou uložené a pošlou se po připojení.';
    return { ok: true, odlozeno: true, zprava };
  }

  /** Smaže data předchozího dítěte a pošle příkaz. Příkaz (smazání paměti) odejde, i když mazání selže. */
  async function predat(id: string, prikaz: PrikazBezId): Promise<PrikazVysledek> {
    let chyba: unknown;
    try { await faze2.noveDite(id); } catch (e) { chyba = e; }
    const vysledek = await link.prikaz(id, prikaz);
    if (chyba) throw chyba;
    return odlozene(id, vysledek);
  }

  app.post('/api/zarizeni', async (request, reply) => reply.code(201).send(store.add(request.body ?? {})));

  app.put<{ Params: { id: string } }>('/api/zarizeni/:id', async (request, reply) => {
    const zmena = validBody(DevicePatch.strict(), request.body);
    store.reload();
    const nyni = store.requireDevice(request.params.id);
    const technicke = Object.entries(zmena).some(([k, v]) => !PRO_SESTRU.has(k) && !isDeepStrictEqual(Reflect.get(nyni, k), v));
    if (technicke && !jeTechnik(request)) return reply.code(403).send({ chyba: JEN_TECHNIK });
    return store.patch(request.params.id, zmena);
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id', { onRequest: requireTechnik }, async ({ params }) => {
    store.remove(params.id);
    await faze2.smazano(params.id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vydat', async ({ params, body }) => {
    const { jmeno, vek, vysetreni, umisteni, zacit } = validBody(Vydani, body);
    // nejdřív yaml: když ho nejde zapsat, nic se nemaže
    store.patch(params.id, { CHILD_NAME: jmeno, CHILD_AGE: vek, PROCEDURE: vysetreni, pamet: [], ...(umisteni === undefined ? {} : { umisteni }) });
    return predat(params.id, { prikaz: 'vydat', jmeno, vek, vysetreni, zacit });
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vratit', async ({ params }) => {
    store.patch(params.id, BEZ_DITETE);
    return predat(params.id, { prikaz: 'vratit' });
  });

  /** starší tlačítko „Nové dítě": totéž co vrácení, ale na potvrzení medvídka se nečeká */
  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/nove-dite', async ({ params }) => {
    const zarizeni = store.patch(params.id, BEZ_DITETE);
    try {
      await faze2.noveDite(params.id);
    } finally {
      void link.prikaz(params.id, { prikaz: 'vratit' }).catch(() => console.error(`Medvídek ${params.id}: smazání paměti se nepodařilo poslat.`));
    }
    return zarizeni;
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/prikaz', async (request, reply) => {
    const { id } = request.params;
    store.requireDevice(id);
    const prikaz = validBody(Prikaz, request.body);
    if (prikaz.prikaz === 'restart' && !jeTechnik(request)) return reply.code(403).send({ chyba: JEN_TECHNIK });
    if (!link.pripojeno(id)) throw new StorageError(409, OFFLINE);
    const { ok, zprava } = await link.prikaz(id, prikaz as PrikazBezId);
    if (!ok && zprava === OFFLINE) throw new StorageError(409, OFFLINE);
    return { ok, zprava };
  });

  app.delete<{ Params: { id: string; index: string } }>('/api/zarizeni/:id/pamet/:index', async ({ params }) => {
    const index = validBody(z.string().regex(/^\d+$/, 'Neplatný pořadový index.'), params.index);
    return store.patch(params.id, (device) => {
      if (Number(index) >= device.pamet.length) throw new StorageError(404, 'Vzpomínka nebyla nalezena.');
      return { pamet: device.pamet.filter((_fact, i) => i !== Number(index)) };
    });
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id/pamet', async ({ params }) =>
    store.patch(params.id, { pamet: [] }));
};
