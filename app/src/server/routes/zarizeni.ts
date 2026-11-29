/**
 * Zařízení: úpravy, „Vydat dítěti" / „Vrátit" / jednoduché příkazy a paměť (viz shared/api.ts).
 * Sestra jen u zařízení svých oddělení; přidání, smazání, restart a technická pole jen správce.
 */
import { uceniHook } from '../uceni/hooks.js';
import { jeMedvidekDoma } from '../domov/smerovani.js';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { FIELDS } from '../../shared/fields.js';
import { KONTEXT_MAX } from '../../shared/iris.js';
import { JAZYK_POPIS, JAZYKY, KROK_POPIS, krokyPro, type Krok } from '../../shared/protokol.js';
import { Device, DevicePatch, Procedura, PROCEDURA_POPIS } from '../../shared/schema.js';
import type { AkceCinnosti } from '../../shared/ucty.js';
import type { PrikazVysledek } from '../../shared/udalosti.js';
import { faze2 as hackyFaze2 } from '../events/hooks.js';
import { link as spojka, type Link, type PrikazBezId } from '../link/index.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { navstevy as spojkaNavstev, type Navstevy } from '../vysetreni/hooks.js';
import type { UpravaNavstevy } from '../vysetreni/kniha.js';
import { requireLocalRequest, sendApiError } from './stav.js';

/**
 * Co smí v PUT měnit sestra: záložky „Údaje o medvídkovi" a „Dítě a vyšetření", hlasitost a paměť.
 * Oddělení (rozhoduje, kdo medvídka vidí) a Wi-Fi síť patří správci.
 */
const PRO_SESTRU = new Set<string>([
  ...FIELDS.filter((f) => f.zalozka === 'zarizeni' || f.zalozka === 'dite').map((f) => f.klic),
  'DEFAULT_VOLUME', 'pamet', 'jazyk',
].filter((klic) => klic !== 'oddeleni' && klic !== 'wifi_profil'));

/** co z upraveného zařízení patří i do probíhající návštěvy */
function doNavstevy(d: Device, zmenena: string[]): UpravaNavstevy {
  const je = (klic: keyof Device) => zmenena.includes(klic);
  return {
    ...(je('nazev') ? { nazev_zarizeni: d.nazev } : {}), ...(je('umisteni') ? { umisteni: d.umisteni } : {}),
    ...(je('CHILD_NAME') ? { dite_jmeno: d.CHILD_NAME } : {}), ...(je('CHILD_AGE') ? { dite_vek: d.CHILD_AGE } : {}),
    ...(je('PROCEDURE') ? { vysetreni: d.PROCEDURE } : {}), ...(je('jazyk') ? { jazyk: d.jazyk } : {}),
  };
}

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
  jazyk: z.enum(JAZYKY).default('cs'),
  /** FÁZE 7: dítě z nemocničního systému a Profil pro HUGO schválený sestrou */
  fhir_patient: z.string().trim().regex(/^[A-Za-z0-9\-.]{1,64}$/, 'Neplatné id pacienta.').optional(),
  kontext: z.string().trim().max(KONTEXT_MAX, `Nejvýše ${KONTEXT_MAX} znaků.`).optional(),
  /** FÁZE 9: id návštěvy založené dopředu (příprava doma, plán) */
  navsteva: z.string().uuid().optional(),
  /** FÁZE 11: PAS (autismus) */
  pas: z.boolean().optional(),
}).strict();

const Kontext = z.object({ text: z.string().trim().max(KONTEXT_MAX, `Nejvýše ${KONTEXT_MAX} znaků.`) }).strict();

const Faze = z.object({ faze: z.string().max(20) }).strict();
const Rict = z.object({
  text: z.string().trim().min(1, 'Napište zprávu.').max(500, 'Nejvýše 500 znaků.'),
  hlas: z.enum(['sestra', 'hugo']),
}).strict();
const ZmenaJazyka = z.object({ jazyk: z.enum(JAZYKY) }).strict();

const Prikaz = z.discriminatedUnion('prikaz', [
  z.object({ prikaz: z.enum(['najit', 'zacit', 'ukoncit', 'restart']) }).strict(),
  z.object({ prikaz: z.literal('hlasitost'), hodnota: z.number().int().min(0, 'Nejméně 0.').max(100, 'Nejvýše 100.') }).strict(),
]);

const BEZ_DITETE = { CHILD_NAME: '', CHILD_AGE: '', pamet: [] as string[], jazyk: 'cs' as const, pas: false };
const OFFLINE = 'Medvídek je offline.';

export interface ZavislostiZarizeni {
  store: YamlStorage;
  link: Link;
  faze2: Pick<typeof hackyFaze2, 'noveDite' | 'smazano'>;
  navstevy: Navstevy;
}

export const zarizeniRoutes: FastifyPluginAsync<Partial<ZavislostiZarizeni>> = async (app, volby) => {
  const store = volby.store ?? storage;
  const link = volby.link ?? spojka;
  const faze2 = volby.faze2 ?? hackyFaze2;
  const navstevy = volby.navstevy ?? spojkaNavstev;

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

  /**
   * Zapíše návštěvu, smaže data předchozího dítěte a pošle příkaz.
   * Příkaz (smazání paměti) odejde, i když zápis nebo mazání selže.
   */
  async function predat(id: string, zapsatNavstevu: () => unknown, prikaz: PrikazBezId): Promise<PrikazVysledek> {
    const chyby: unknown[] = [];
    // návštěva dřív než příkaz: odpovědi medvídka už musí patřit novému dítěti
    try { zapsatNavstevu(); } catch (e) { chyby.push(e); }
    try { await faze2.noveDite(id); } catch (e) { chyby.push(e); }
    const vysledek = await link.prikaz(id, prikaz);
    if (chyby.length) throw chyby[0];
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
    navstevy.upravit(ulozene.id, doNavstevy(ulozene, zmenena));
    return ulozene;
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id', { onRequest: requireSpravce }, async (request) => {
    const { id } = request.params;
    const { nazev } = store.requireDevice(id);
    store.remove(id);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Smazáno zařízení ${nazev}`, zarizeni: id });
    try {
      navstevy.ukoncit(id); // návštěva zůstává pro Výsledky, od teď jí běží retence
    } finally {
      await faze2.smazano(id);
    }
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vydat', async (request, reply) => {
    const { id } = request.params;
    if (jeMedvidekDoma(id)) return reply.code(409).send({ chyba: 'Medvídek je zapůjčený domů. Nejdřív ukončete zápůjčku.' });
    const { jmeno, vek, vysetreni, umisteni, zacit, jazyk, fhir_patient: zTela, kontext, navsteva, pas = false } = validBody(Vydani, request.body);
    const cekajici = navsteva ? navstevy.podleId(navsteva) : undefined;
    // dítě z IRIS vybrané už při založení návštěvy: profil a vazba Encounter → Patient jako při vydání přímo z IRIS
    const fhir_patient = zTela ?? cekajici?.fhir_patient;
    if (navsteva && (!cekajici || cekajici.stav !== 'ceka')) throw new StorageError(409, 'Návštěva už není volná (má medvídka nebo je uzavřená).');
    if (cekajici && !vidiOddeleni(request.uzivatel!, cekajici.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    const priprava = cekajici?.priprava?.map((p) => p.krok).join(',');
    // nejdřív yaml: když ho nejde zapsat, nic se nemaže
    const vydane = store.patch(id, { CHILD_NAME: jmeno, CHILD_AGE: vek, PROCEDURE: vysetreni, jazyk, pas, pamet: [], ...(umisteni === undefined ? {} : { umisteni }) });
    zaznamenatCinnost(request, { akce: 'vydat', popis: `${vydane.nazev} → ${popisDitete(vydane)}${fhir_patient ? ' (z nemocničního systému)' : ''}`, zarizeni: id });
    // profil schválila sestra v aplikaci; do záznamu jen to, že odešel, nikdy jeho text
    if (kontext) zaznamenatCinnost(request, { akce: 'profil_odeslan', popis: `${vydane.nazev}: Profil pro HUGO odeslán s vydáním`, zarizeni: id });
    return predat(id, () => navstevy.vydat({
      zarizeni: id, nazev_zarizeni: vydane.nazev, oddeleni: vydane.oddeleni, umisteni: vydane.umisteni,
      vysetreni, jazyk, dite_jmeno: jmeno, dite_vek: vek, ...(fhir_patient ? { fhir_patient } : {}),
    }, navsteva), {
      // FÁZE 11: pas posílat vždy (firmware ho při novém dítěti vypne a čeká ho u každého vydat)
      prikaz: 'vydat', jmeno, vek, vysetreni, zacit, jazyk, pas, ...(kontext ? { kontext } : {}),
      // FÁZE 9 (PROTOCOL 8b): plán a připravené kroky z domova
      ...(cekajici?.plan?.text ? { plan: cekajici.plan.text } : {}), ...(priprava ? { pripraveno: priprava } : {}),
    });
  });

  /** smaže dítě ze zařízení a zapíše, komu byl medvídek vydaný */
  function odebratDite(request: FastifyRequest, id: string): Device {
    const pred = store.requireDevice(id);
    const po = store.patch(id, BEZ_DITETE);
    zaznamenatCinnost(request, { akce: 'vratit', popis: `Pacient odepnut od medvídka ${pred.nazev} (${popisDitete(pred)})`, zarizeni: id });
    return po;
  }

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vratit', async (request) => {
    // FÁZE 10: rozhovor vyhodnotit (zachytit přepis) dřív, než ho Vrátit smaže
    uceniHook.zachytit(request.params.id);
    odebratDite(request, request.params.id);
    return predat(request.params.id, () => navstevy.ukoncit(request.params.id), { prikaz: 'vratit' });
  });

  /** starší tlačítko „Nové dítě": totéž co vrácení, ale na potvrzení medvídka se nečeká */
  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/nove-dite', async (request) => {
    const { params } = request;
    uceniHook.zachytit(params.id);
    const zarizeni = odebratDite(request, params.id);
    try {
      try {
        navstevy.ukoncit(params.id);
      } finally {
        await faze2.noveDite(params.id);
      }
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
    // změny nastavení do záznamu činností (najít / začít / ukončit jsou jen úkony)
    const zmena = prikaz.prikaz === 'restart' ? 'restart' : prikaz.prikaz === 'hlasitost' ? `hlasitost ${prikaz.hodnota} %` : null;
    if (ok && zmena) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', zarizeni: id, popis: `${store.requireDevice(id).nazev}: ${zmena}` });
    return { ok, zprava };
  });

  /* ------------------------------------------------- FÁZE 5: vyšetření */

  /** příkaz připojenému medvídkovi + záznam činností; offline 409 a nic se nezapisuje */
  async function poslat(
    request: FastifyRequest, id: string, prikaz: PrikazBezId, akce: AkceCinnosti, popis: string,
  ): Promise<PrikazVysledek> {
    const { nazev } = store.requireDevice(id);
    if (!link.pripojeno(id)) throw new StorageError(409, OFFLINE);
    const { ok, zprava } = await link.prikaz(id, prikaz);
    if (!ok && zprava === OFFLINE) throw new StorageError(409, OFFLINE);
    zaznamenatCinnost(request, { akce, popis: `${nazev}: ${popis}${ok ? '' : ' (nepotvrzeno)'}`, zarizeni: id });
    return { ok, zprava };
  }

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/faze', async (request) => {
    const { id } = request.params;
    const { faze } = validBody(Faze, request.body);
    const kroky: readonly string[] = krokyPro(navstevy.aktivni(id)?.vysetreni ?? store.requireDevice(id).PROCEDURE);
    if (!kroky.includes(faze)) {
      throw new StorageError(400, 'Zkontrolujte zadané hodnoty.', { faze: 'Tento krok do vyšetření dítěte nepatří.' });
    }
    // do návštěvy se krok zapíše, až ho medvídek ohlásí zprávou „faze" (stejně jako po tlačítku K2)
    return poslat(request, id, { prikaz: 'faze', faze: faze as Krok }, 'faze', `krok vyšetření ${KROK_POPIS[faze as Krok]}`);
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/souhrn', async (request) =>
    poslat(request, request.params.id, { prikaz: 'souhrn' }, 'souhrn_vyzadan', 'vyžádáno předání pro sestru'));

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/rict', async (request) => {
    const { text, hlas } = validBody(Rict, request.body);
    // do záznamu nikdy text zprávy: je to řeč o dítěti
    return poslat(request, request.params.id, { prikaz: 'rict', text, hlas }, 'zprava_diteti',
      `zpráva dítěti (${hlas === 'sestra' ? 'hlas sestry' : 'Hugův hlas'})`);
  });

  /** FÁZE 7: Profil pro HUGO (schválený sestrou) medvídkovi jako config kontext; text nikdy do záznamu činností */
  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/kontext', async (request) => {
    const { id } = request.params;
    const { text } = validBody(Kontext, request.body);
    const { nazev } = store.requireDevice(id);
    if (!link.posliConfig(id, { kontext: text })) throw new StorageError(409, OFFLINE);
    zaznamenatCinnost(request, { akce: 'profil_odeslan', popis: `${nazev}: Profil pro HUGO ${text ? 'odeslán' : 'smazán'}`, zarizeni: id });
    return { ok: true, zprava: '' } satisfies PrikazVysledek;
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/jazyk', async (request) => {
    const { id } = request.params;
    const { jazyk } = validBody(ZmenaJazyka, request.body);
    const ulozene = store.patch(id, { jazyk });
    link.posliConfig(id, { jazyk }); // offline: dostane ho v celé konfiguraci po připojení
    zaznamenatCinnost(request, { akce: 'jazyk', popis: `${ulozene.nazev}: jazyk dítěte ${JAZYK_POPIS[jazyk]}`, zarizeni: id });
    navstevy.upravit(id, { jazyk });
    return ulozene;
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
