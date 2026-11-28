/**
 * Zařízení: úpravy, „Vydat dítěti" / „Vrátit" / jednoduché příkazy a paměť (viz shared/api.ts).
 * Sestra jen u zařízení svých oddělení; přidání, smazání, restart a technická pole jen správce.
 */
import { isDeepStrictEqual } from 'node:util';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { FIELDS } from '../../shared/fields.js';
import { Device, DevicePatch, Procedura, PROCEDURA_POPIS } from '../../shared/schema.js';
import type { PrikazVysledek } from '../../shared/udalosti.js';
import { faze2 as hackyFaze2 } from '../events/hooks.js';
import { link as spojka, type Link, type PrikazBezId } from '../link/index.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

/**
 * Co smí v PUT měnit sestra: záložky „Údaje o medvídkovi" a „Dítě a vyšetření", hlasitost a paměť.
 * Oddělení (rozhoduje, kdo medvídka vidí) a Wi-Fi síť patří správci.
 */
const PRO_SESTRU = new Set<string>([
  ...FIELDS.filter((f) => f.zalozka === 'zarizeni' || f.zalozka === 'dite').map((f) => f.klic),
  'DEFAULT_VOLUME', 'pamet',
].filter((klic) => klic !== 'oddeleni' && klic !== 'wifi_profil'));

/** „Ema, věk 6, odběr krve“ do záznamu činností */
function popisDitete(d: Pick<Device, 'CHILD_NAME' | 'CHILD_AGE' | 'PROCEDURE'>): string {
  return [d.CHILD_NAME || 'dítě bez jména', d.CHILD_AGE ? `věk ${d.CHILD_AGE}` : '', PROCEDURA_POPIS[d.PROCEDURE].toLowerCase()]
    .filter(Boolean).join(', ');
}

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
  app.addHook('onRequest', requireUzivatel);
  // každá cesta s :id patří jednomu zařízení: sestra jen na svém oddělení
  app.addHook('onRequest', async (request, reply) => {
    const { id } = (request.params ?? {}) as { id?: string };
    if (!id) return undefined;
    store.reload();
    const zarizeni = store.getDevice(id);
    if (!zarizeni) return reply.code(404).send({ chyba: 'Zařízení nebylo nalezeno.' });
    if (!vidiOddeleni(request.uzivatel!, zarizeni.oddeleni)) return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    return undefined;
  });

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

  app.post('/api/zarizeni', { onRequest: requireSpravce }, async (request, reply) => {
    const zarizeni = store.add(request.body ?? {});
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Přidáno zařízení ${zarizeni.nazev}`, zarizeni: zarizeni.id });
    return reply.code(201).send(zarizeni);
  });

  app.put<{ Params: { id: string } }>('/api/zarizeni/:id', async (request, reply) => {
    const zmena = validBody(DevicePatch.strict(), request.body);
    store.reload();
    const nyni = store.requireDevice(request.params.id);
    const zmenena = Object.entries(zmena).filter(([k, v]) => !isDeepStrictEqual(Reflect.get(nyni, k), v)).map(([k]) => k);
    if (request.uzivatel!.role !== 'spravce' && zmenena.some((k) => !PRO_SESTRU.has(k))) {
      return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    }
    const ulozene = store.patch(request.params.id, zmena);
    // jen názvy polí: hodnoty můžou být údaje o dítěti
    if (zmenena.length) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `${ulozene.nazev}: upraveno ${zmenena.join(', ')}`, zarizeni: ulozene.id });
    return ulozene;
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id', { onRequest: requireSpravce }, async (request) => {
    const { id } = request.params;
    const { nazev } = store.requireDevice(id);
    store.remove(id);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Smazáno zařízení ${nazev}`, zarizeni: id });
    await faze2.smazano(id);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vydat', async (request) => {
    const { id } = request.params;
    const { jmeno, vek, vysetreni, umisteni, zacit } = validBody(Vydani, request.body);
    // nejdřív yaml: když ho nejde zapsat, nic se nemaže
    const vydane = store.patch(id, { CHILD_NAME: jmeno, CHILD_AGE: vek, PROCEDURE: vysetreni, pamet: [], ...(umisteni === undefined ? {} : { umisteni }) });
    zaznamenatCinnost(request, { akce: 'vydat', popis: `${vydane.nazev} → ${popisDitete(vydane)}`, zarizeni: id });
    return predat(id, { prikaz: 'vydat', jmeno, vek, vysetreni, zacit });
  });

  /** smaže dítě ze zařízení a zapíše, komu byl medvídek vydaný */
  function odebratDite(request: FastifyRequest, id: string): Device {
    const pred = store.requireDevice(id);
    const po = store.patch(id, BEZ_DITETE);
    zaznamenatCinnost(request, { akce: 'vratit', popis: `${pred.nazev} vrácen (${popisDitete(pred)})`, zarizeni: id });
    return po;
  }

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vratit', async (request) => {
    odebratDite(request, request.params.id);
    return predat(request.params.id, { prikaz: 'vratit' });
  });

  /** starší tlačítko „Nové dítě": totéž co vrácení, ale na potvrzení medvídka se nečeká */
  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/nove-dite', async (request) => {
    const { params } = request;
    const zarizeni = odebratDite(request, params.id);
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
    if (prikaz.prikaz === 'restart' && request.uzivatel!.role !== 'spravce') return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    if (!link.pripojeno(id)) throw new StorageError(409, OFFLINE);
    const { ok, zprava } = await link.prikaz(id, prikaz as PrikazBezId);
    if (!ok && zprava === OFFLINE) throw new StorageError(409, OFFLINE);
    return { ok, zprava };
  });

  app.delete<{ Params: { id: string; index: string } }>('/api/zarizeni/:id/pamet/:index', async (request) => {
    const { params } = request;
    const index = validBody(z.string().regex(/^\d+$/, 'Neplatný pořadový index.'), params.index);
    const po = store.patch(params.id, (device) => {
      if (Number(index) >= device.pamet.length) throw new StorageError(404, 'Vzpomínka nebyla nalezena.');
      return { pamet: device.pamet.filter((_fact, i) => i !== Number(index)) };
    });
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `${po.nazev}: smazána vzpomínka`, zarizeni: po.id });
    return po;
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id/pamet', async (request) => {
    const po = store.patch(request.params.id, { pamet: [] });
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `${po.nazev}: smazána paměť`, zarizeni: po.id });
    return po;
  });
};
