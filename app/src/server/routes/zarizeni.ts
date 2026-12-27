/**
 * Zařízení: úpravy, „Vydat dítěti" / „Vrátit" / jednoduché příkazy a paměť (viz shared/api.ts).
 * Sestra jen u zařízení svých oddělení; přidání, smazání, restart a technická pole jen správce.
 */
import { uceniHook } from '../uceni/hooks.js';
import { isDeepStrictEqual } from 'node:util';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { FIELDS } from '../../shared/fields.js';
import { KONTEXT_MAX } from '../../shared/iris.js';
import { CilPredani, stejnyCil } from '../../shared/predani.js';
import { JAZYK_POPIS, JAZYKY, KROK_POPIS, krokyPro, type Krok } from '../../shared/protokol.js';
import { Device, DevicePatch, Procedura } from '../../shared/schema.js';
import type { AkceCinnosti } from '../../shared/ucty.js';
import type { PrikazVysledek } from '../../shared/udalosti.js';
import { faze2 as hackyFaze2 } from '../events/hooks.js';
import { MEDVIDEK_ODPOJEN, link as spojka, type Link, type PrikazBezId } from '../link/index.js';
import { produkce } from '../podminky.js';
import { storage, StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { revizePameti } from '../ucty/pamet.js';
import { revizeVraceni } from '../ucty/vraceni.js';
import { BEZ_OPRAVNENI, prihlasenyZPozadavku, requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import { overitNavstevu, pouzeNavsteva, vazba } from '../vysetreni/prikazy.js';
import { navstevy as spojkaNavstev, type Navstevy } from '../vysetreni/hooks.js';
import type { VyberPacienta } from '../iris/vyber.js';
import { chybaPrirazeni, type UpravaNavstevy } from '../vysetreni/kniha.js';
import { requireLocalRequest, sendApiError } from './stav.js';

/**
 * Co smí v PUT měnit sestra: záložky „Údaje o medvídkovi" a „Dítě a vyšetření", hlasitost a jazyk.
 * Jen ve vývoji lze naplnit prázdnou paměť. Mazání vždy vyžaduje kontrolu seznamu.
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

const Cil = z.object({
  mac: z.string().max(17),
  oddeleni: Device.shape.oddeleni,
}).strict();
const PredZmenou = Cil.extend({
  // Původní hodnoty musí odpovídat uloženým přesně, bez náhradních hodnot ze schématu (např. VOICE_ID).
  hodnoty: z.record(z.unknown()),
}).strict();
const ZmenaZarizeni = DevicePatch.extend({ ...vazba, pred_zmenou: PredZmenou.optional() }).strict();
const ZMENA_NASTAVENI = 'Nastavení medvídka se mezitím změnilo. Zkontrolujte aktuální hodnoty a upravte je znovu.';
// Chybějící údaje odmítneme až po ověření návštěvy, aby zůstalo zřejmé případné předání.
const SmazaniPameti = z.object({ ...vazba, revize_pameti: z.string().optional() }).strict();
const ZMENA_PAMETI = 'Paměť se mezitím změnila. Zkontrolujte aktuální seznam.';
const ZMENA_CILE = 'Zkontrolujte oddělení a vyberte medvídka znovu.';
const ZMENA_VRACENI = 'Údaje pro vrácení se změnily. Zkontrolujte medvídka a návštěvu znovu.';
// I poškozenou revizi posuzujeme až po kontrole původní návštěvy.
const Vraceni = z.object({ ...vazba, revize_vraceni: z.unknown().optional() }).strict();
const VRATIT = '/api/zarizeni/:id/vratit';
const NOVE_DITE = '/api/zarizeni/:id/nove-dite';
const chybaCile = (request: FastifyRequest) =>
  request.routeOptions.url === VRATIT || request.routeOptions.url === NOVE_DITE ? ZMENA_VRACENI : ZMENA_CILE;
const nejistePredani = () => new StorageError(503, 'Předání se nepodařilo ověřit. Zkontrolujte aktuální návštěvu a stav medvídka.');

function uzivatelProZapis(request: FastifyRequest, d: Device) {
  const p = prihlasenyZPozadavku(request);
  if (!p || p.relace.id !== request.relaceId || p.relace.zamceno || p.uzivatel.musi_zmenit_heslo
    || p.uzivatel.id !== request.uzivatel?.id || p.uzivatel.role !== request.uzivatel?.role || !vidiOddeleni(p.uzivatel, d.oddeleni)) {
    throw new StorageError(403, BEZ_OPRAVNENI);
  }
  return { role: p.uzivatel.role, oddeleni: p.uzivatel.oddeleni };
}

/** Adresa patří spárovanému medvídkovi. Medvídek rezervovaný pro domov v přehledu chybí. */
function vPrehledu(d: Device, chyba = ZMENA_NASTAVENI): Device {
  const [viditelny] = hackyFaze2.overlay([d]);
  if (viditelny?.id !== d.id) throw new StorageError(409, chyba);
  return viditelny;
}

function overitPuvodniNastaveni(nyni: Device, klice: string[], pred: z.infer<typeof PredZmenou> | undefined) {
  const { mac } = vPrehledu(nyni);
  if (!pred && !produkce()) return;
  // I stejný výsledek mohl mezitím uložit někdo jiný. Kontrolujeme všechny zaslané klíče.
  const hodnoty = Object.fromEntries(klice.map((k) => [k, Reflect.get(nyni, k)]));
  if (!pred || pred.mac !== mac || pred.oddeleni !== nyni.oddeleni || !isDeepStrictEqual(pred.hodnoty, hodnoty)) {
    throw new StorageError(409, ZMENA_NASTAVENI);
  }
}

const obsazeny = (d: Device) => Boolean(d.CHILD_NAME || d.CHILD_AGE || d.pamet.length || d.pas);

const Vydani = z.object({
  cil: CilPredani.optional(),
  jmeno: z.string().trim().max(40, 'Nejvýše 40 znaků.'),
  vek: Device.shape.CHILD_AGE,
  vysetreni: Procedura,
  umisteni: z.string().trim().max(80, 'Nejvýše 80 znaků.').optional(),
  zacit: z.boolean(),
  jazyk: z.enum(JAZYKY).default('cs'),
  /** FÁZE 7: dítě z nemocničního systému a Profil pro HUGO schválený sestrou */
  fhir_patient: z.string().trim().regex(/^(?!\.{1,2}$)[A-Za-z0-9\-.]{1,64}$/, 'Neplatný identifikátor pacienta.').optional(),
  fhir_vyber: z.string().uuid().optional(),
  kontext: z.string().trim().max(KONTEXT_MAX, `Nejvýše ${KONTEXT_MAX} znaků.`).optional(),
  /** FÁZE 9: id návštěvy založené dopředu (příprava doma, plán) */
  navsteva: z.string().uuid().optional(),
  /** FÁZE 11: PAS (autismus) */
  pas: z.boolean().optional(),
}).strict();

const Kontext = z.object({ ...vazba, text: z.string().trim().max(KONTEXT_MAX, `Nejvýše ${KONTEXT_MAX} znaků.`) }).strict();

const Faze = z.object({ ...vazba, faze: z.string().max(20) }).strict();
const Rict = z.object({
  ...vazba,
  text: z.string().trim().min(1, 'Napište zprávu.').max(500, 'Nejvýše 500 znaků.'),
  hlas: z.enum(['sestra', 'hugo']),
}).strict();
const ZmenaJazyka = z.object({ ...vazba, jazyk: z.enum(JAZYKY) }).strict();

const Prikaz = z.discriminatedUnion('prikaz', [
  z.object({ ...vazba, prikaz: z.enum(['najit', 'zacit', 'ukoncit', 'restart']) }).strict(),
  z.object({ ...vazba, prikaz: z.literal('hlasitost'), hodnota: z.number().int().min(0, 'Nejméně 0.').max(100, 'Nejvýše 100.') }).strict(),
]);

const BEZ_DITETE = { CHILD_NAME: '', CHILD_AGE: '', pamet: [] as string[], jazyk: 'cs' as const, pas: false };

export interface ZavislostiZarizeni {
  store: YamlStorage;
  link: Link;
  faze2: Pick<typeof hackyFaze2, 'noveDite' | 'smazano'>;
  navstevy: Navstevy;
  vyberPacienta: VyberPacienta;
}

export const zarizeniRoutes: FastifyPluginAsync<Partial<ZavislostiZarizeni>> = async (app, volby) => {
  const store = volby.store ?? storage;
  const link = volby.link ?? spojka;
  const faze2 = volby.faze2 ?? hackyFaze2;
  const navstevy = volby.navstevy ?? spojkaNavstev;
  const predavani = new Set<string>();
  const priPrijeti = new WeakMap<FastifyRequest, z.infer<typeof Cil> & { navsteva: string | null }>();

  function overitPrikaz(id: string, navsteva: string | null | undefined, vraceni = false) {
    overitNavstevu(navstevy.aktivni(id)?.id, navsteva);
    const ceka = link.spojeni(id)?.nepotvrzeno;
    if (predavani.has(id) || (ceka && !(vraceni && (ceka === 'vydat' || ceka === 'vratit')))) {
      throw new StorageError(409, 'Počkejte, až medvídek potvrdí předchozí příkaz.');
    }
  }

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
    if (request.method === 'POST') {
      const { mac, oddeleni } = vPrehledu(zarizeni, chybaCile(request));
      priPrijeti.set(request, { mac, oddeleni, navsteva: navstevy.aktivni(id)?.id ?? null });
    }
    return undefined;
  });

  /** Tělo může dorazit až po přesunu, novém párování nebo předání medvídka. */
  function stejnyMedvidek(request: FastifyRequest, d: Device) {
    const pred = priPrijeti.get(request);
    const chyba = chybaCile(request);
    const viditelny = vPrehledu(d, chyba);
    if (!pred || pred.oddeleni !== d.oddeleni || pred.mac !== viditelny.mac) {
      throw new StorageError(409, chyba);
    }
    return { cil: pred, viditelny };
  }

  function overitCil(request: FastifyRequest, d: Device) {
    const uzivatel = uzivatelProZapis(request, d);
    const { cil, viditelny } = stejnyMedvidek(request, d);
    const aktivni = navstevy.aktivni(d.id);
    if (aktivni && !vidiOddeleni(uzivatel, aktivni.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    overitNavstevu(aktivni?.id, cil.navsteva);
    return { uzivatel, cil, viditelny };
  }

  /** Při chybě YAML úložiště dál nabízí poslední čitelné údaje. Pro odeslání nestačí. */
  function nacistProOdeslani(id: string) {
    store.reload();
    if (store.getSnapshot().chybySouboru.length) throw new StorageError(409, 'Před odesláním opravte chyby v nastavení Centra.');
    return store.requireDevice(id);
  }

  /** Příkazy bez zápisu do YAML nemají vlastní načtení v úložišti. */
  function predPrikazem(request: FastifyRequest, id: string, navsteva: string | null | undefined) {
    const d = nacistProOdeslani(id);
    overitCil(request, d);
    overitPrikaz(id, navsteva);
    return d;
  }

  /** Offline nebo bez potvrzení: změna je uložená a link příkaz pošle později, proto ok + odlozeno. */
  function odlozene(id: string, v: PrikazVysledek): PrikazVysledek {
    if (v.ok) return { ok: true, zprava: v.zprava, odlozeno: false };
    const spojeni = link.spojeni(id);
    const zprava = !spojeni ? 'Medvídek není spárovaný. Údaje jsou uložené.'
      : spojeni.pripojeno ? 'Medvídek příkaz zatím nepotvrdil. Pošleme ho znovu, nejpozději po připojení.'
        : `${MEDVIDEK_ODPOJEN} Údaje jsou uložené a pošlou se po připojení.`;
    return { ok: true, odlozeno: true, zprava };
  }

  /** Po úklidu posíláme smazání i při výpadku relace či knihy, vždy jen původnímu medvídkovi. */
  function overitVraceni(request: FastifyRequest, id: string) {
    try {
      const nyni = nacistProOdeslani(id);
      const { cil: pred } = stejnyMedvidek(request, nyni);
      const aktivni = navstevy.aktivni(id);
      const ceka = link.spojeni(id)?.nepotvrzeno;
      if (obsazeny(nyni) || (aktivni && aktivni.id !== pred.navsteva)
        || (ceka && ceka !== 'vratit' && ceka !== 'vydat')) throw nejistePredani();
    } catch {
      throw nejistePredani();
    }
  }

  app.post('/api/zarizeni', { onRequest: requireSpravce }, async (request, reply) => {
    const zarizeni = store.add(request.body ?? {});
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Přidáno zařízení ${zarizeni.nazev}`, zarizeni: zarizeni.id });
    return reply.code(201).send(zarizeni);
  });

  app.put<{ Params: { id: string } }>('/api/zarizeni/:id', async (request) => {
    const { navsteva: puvodni, pred_zmenou, ...zmena } = validBody(ZmenaZarizeni, request.body);
    const klice = Object.keys(zmena);
    let zmenena: string[] = [];
    const ulozene = store.patch(request.params.id, (nyni) => {
      // Úložiště právě znovu načetlo YAML. Od kontroly do zápisu nesmí přijít další načtení.
      const uzivatel = uzivatelProZapis(request, nyni);
      zmenena = klice.filter((k) => !isDeepStrictEqual(Reflect.get(nyni, k), Reflect.get(zmena, k)));
      if (uzivatel.role !== 'spravce' && zmenena.some((k) => !PRO_SESTRU.has(k))) {
        throw new StorageError(403, BEZ_OPRAVNENI);
      }
      overitPrikaz(nyni.id, puvodni);
      const navsteva = navstevy.aktivni(nyni.id);
      if (produkce() && zmenena.some((k) => ['CHILD_NAME', 'CHILD_AGE', 'pas', 'pamet'].includes(k)
        || (k === 'PROCEDURE' && navsteva))) {
        throw new StorageError(409, 'Údaje dítěte nastavte při vydání medvídka. Před změnou dítěte ho nejdřív vraťte.');
      }
      if (nyni.pamet.length && zmenena.includes('pamet')) {
        throw new StorageError(409, 'Vzpomínky odstraňte v přehledu paměti medvídka.');
      }
      if (produkce() && zmenena.includes('mac')) throw new StorageError(409, 'Adresu medvídka nastavte při párování.');
      if (zmenena.includes('oddeleni') && (navsteva || obsazeny(nyni))) {
        throw new StorageError(409, 'Před změnou oddělení nejdřív vraťte medvídka.');
      }
      if (navsteva && (navsteva.rodic || navsteva.fhir_patient || navsteva.planovano !== undefined)
          && zmenena.some((k) => ['CHILD_NAME', 'CHILD_AGE', 'PROCEDURE'].includes(k))) {
        throw new StorageError(409, 'Údaje dítěte nelze změnit u propojené návštěvy. Nejdřív vraťte medvídka.');
      }
      overitPuvodniNastaveni(nyni, klice, pred_zmenou);
      return zmena;
    });
    // jen názvy polí: hodnoty můžou být údaje o dítěti
    if (zmenena.length) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `${ulozene.nazev}: upraveno ${zmenena.join(', ')}`, zarizeni: ulozene.id });
    navstevy.upravit(ulozene.id, doNavstevy(ulozene, zmenena));
    return pred_zmenou ? vPrehledu(ulozene) : ulozene;
  });

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id', { onRequest: requireSpravce }, async (request) => {
    const { id } = request.params;
    const d = store.requireDevice(id);
    if (predavani.has(id) || link.spojeni(id)?.nepotvrzeno || (produkce() && (navstevy.aktivni(id) || obsazeny(d)))) {
      throw new StorageError(409, 'Před odebráním zařízení vraťte medvídka a ověřte smazání paměti.');
    }
    const { nazev } = d;
    store.remove(id);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Smazáno zařízení ${nazev}`, zarizeni: id });
    try {
      navstevy.ukoncit(id); // návštěva zůstává pro Výsledky, od teď jí běží retence
    } finally {
      await faze2.smazano(id);
    }
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/vydat', async (request) => {
    const { id } = request.params;
    const { cil, jmeno, vek, vysetreni, umisteni, zacit, jazyk, fhir_patient: zTela, fhir_vyber, kontext, navsteva, pas = false } = validBody(Vydani, request.body);

    function pripravit(pred: Device) {
      const { uzivatel, viditelny } = overitCil(request, pred);
      // V cíli je původní místnost. Sestra může při vydání záměrně zadat jinou.
      if ((produkce() && !cil?.mac) || (cil && !stejnyCil(cil, viditelny))) {
        throw new StorageError(409, 'Zkontrolujte název, oddělení a místnost a vyberte medvídka znovu.');
      }
      const cekajici = navsteva ? navstevy.podleId(navsteva) : undefined;
      if (cekajici && !vidiOddeleni(uzivatel, cekajici.oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
      const udaje = {
        zarizeni: id, nazev_zarizeni: pred.nazev, oddeleni: pred.oddeleni, umisteni: umisteni ?? pred.umisteni,
        vysetreni, jazyk, dite_jmeno: jmeno, dite_vek: vek, ...(zTela ? { fhir_patient: zTela } : {}),
      };
      const chyba = navsteva ? chybaPrirazeni(cekajici, udaje) : undefined;
      if (chyba) throw new StorageError(409, chyba);
      if (fhir_vyber && (!zTela || navsteva)) throw new StorageError(409, 'Vyberte dítě znovu v nemocničním systému.');
      let vazbaPacienta: string | undefined;
      if (!navsteva && zTela) {
        if (!volby.vyberPacienta) throw new StorageError(409, 'Nemocniční systém není připojen.');
        vazbaPacienta = volby.vyberPacienta.vybrat(request.relaceId, zTela, fhir_vyber, jmeno, vek, pred.oddeleni);
      }
      if (obsazeny(pred) || navstevy.aktivni(id)) {
        throw new StorageError(409, 'Medvídek už není volný. Zkontrolujte návštěvu a před dalším vydáním ho vraťte.');
      }
      // Ověříme až při předání. Spojení se mohlo změnit od otevření průvodce.
      const spoj = link.spojeni(id);
      if (predavani.has(id) || spoj?.nepotvrzeno) {
        throw new StorageError(409, 'Medvídek ještě nepotvrdil předchozí příkaz. Do té doby ho nepředávejte dalšímu dítěti.');
      }
      if (spoj?.v_rozhovoru || (spoj?.pripojeno && spoj.stav !== 'klid')) {
        throw new StorageError(409, 'Medvídek zatím není připravený. Počkejte, až bude v klidu.');
      }
      if (produkce() && !spoj?.pripojeno) {
        throw new StorageError(409, 'Před vydáním připojte medvídka k Centru a počkejte, až bude v klidu.');
      }
      return { pred, udaje, cekajici, vazbaPacienta };
    }

    // Podklady pro knihu i návrat po chybě patří přesně k načtení, nad kterým zapisujeme.
    let podklady!: ReturnType<typeof pripravit>;
    const vydane = store.patch(id, (nyni) => {
      podklady = pripravit(nyni);
      return { CHILD_NAME: jmeno, CHILD_AGE: vek, PROCEDURE: vysetreni, jazyk, pas, pamet: [], ...(umisteni === undefined ? {} : { umisteni }) };
    });
    const { pred, udaje, cekajici, vazbaPacienta } = podklady;
    try {
      navstevy.vydat(udaje, navsteva, vazbaPacienta);
    } catch (e) {
      store.patch(id, (nyni) => {
        if (!isDeepStrictEqual(nyni, vydane)) throw nejistePredani();
        return { ...BEZ_DITETE, PROCEDURE: pred.PROCEDURE, jazyk: pred.jazyk, umisteni: pred.umisteni };
      });
      throw e;
    }
    if (!navsteva && zTela) volby.vyberPacienta!.zapomenout(request.relaceId, zTela);
    const vydanaNavsteva = navstevy.aktivni(id)?.id;
    predavani.add(id);
    try {
      await faze2.noveDite(id);
      // Po uložení už nelze hlásit pouhé zamítnutí. Při změně neposílat údaje jinému medvídkovi.
      const nyni = nacistProOdeslani(id);
      uzivatelProZapis(request, nyni);
      stejnyMedvidek(request, nyni);
      const aktualni = navstevy.aktivni(id);
      const spoj = link.spojeni(id);
      // Po uložení musí zařízení i kniha odpovídat výslednému umístění.
      if (!aktualni || aktualni.id !== vydanaNavsteva || (navsteva && aktualni.id !== navsteva) || aktualni.oddeleni !== nyni.oddeleni
        || nyni.nazev !== udaje.nazev_zarizeni || nyni.umisteni !== udaje.umisteni
        || aktualni.nazev_zarizeni !== udaje.nazev_zarizeni || aktualni.umisteni !== udaje.umisteni
        || aktualni.dite_jmeno !== jmeno || aktualni.dite_vek !== vek || aktualni.vysetreni !== vysetreni
        || nyni.CHILD_NAME !== jmeno || nyni.CHILD_AGE !== vek || nyni.PROCEDURE !== vysetreni
        || nyni.jazyk !== jazyk || nyni.pas !== pas || spoj?.nepotvrzeno || spoj?.v_rozhovoru
        || (spoj?.pripojeno && spoj.stav !== 'klid')) throw nejistePredani();
    } catch {
      throw nejistePredani();
    } finally {
      predavani.delete(id);
    }
    zaznamenatCinnost(request, { akce: 'vydat', popis: `Medvídek ${vydane.nazev} vydán dítěti`, zarizeni: id });
    const priprava = cekajici?.priprava?.map((p) => p.krok).join(',');
    // profil schválila sestra v aplikaci; do záznamu jen to, že odešel, nikdy jeho text
    if (kontext) zaznamenatCinnost(request, { akce: 'profil_odeslan', popis: `${vydane.nazev}: Profil pro HUGO odeslán s vydáním`, zarizeni: id });
    return odlozene(id, await link.prikaz(id, {
      // FÁZE 11: pas posílat vždy (firmware ho při novém dítěti vypne a čeká ho u každého vydat)
      prikaz: 'vydat', jmeno, vek, vysetreni, zacit, jazyk, pas, ...(kontext ? { kontext } : {}),
      // FÁZE 9 (PROTOCOL 8b): plán a připravené kroky z domova
      ...(cekajici?.plan?.text ? { plan: cekajici.plan.text } : {}), ...(priprava ? { pripraveno: priprava } : {}),
    }));
  });

  function odebratDite(request: FastifyRequest, id: string): Device {
    const { navsteva, revize_vraceni } = validBody(Vraceni, request.body === undefined ? {} : request.body);
    let pripraveno = false;
    try {
      return store.patch(id, (nyni) => {
        const { cil, viditelny } = overitCil(request, nyni);
        overitPrikaz(id, navsteva, true);
        if ((produkce() || revize_vraceni !== undefined) && revize_vraceni !== revizeVraceni(viditelny, cil.navsteva)) {
          throw new StorageError(409, ZMENA_VRACENI);
        }
        uceniHook.zachytit(id);
        // Trvalý požadavek na smazání musí předcházet uvolnění v YAML.
        link.pripravitVraceni(id);
        pripraveno = true;
        return { ...BEZ_DITETE, PROCEDURE: store.getSettings().vychozi.PROCEDURE };
      });
    } catch (e) {
      if (pripraveno) throw nejistePredani();
      throw e;
    }
  }

  async function vratit(request: FastifyRequest, id: string, cekat: boolean) {
    const po = odebratDite(request, id);
    predavani.add(id);
    try {
      const chyby: unknown[] = [];
      try { navstevy.ukoncit(id); } catch (e) { chyby.push(e); }
      try { await faze2.noveDite(id); } catch (e) { chyby.push(e); }
      overitVraceni(request, id);
      const prikaz = link.prikaz(id, { prikaz: 'vratit' });
      // Starší tlačítko „Nové dítě“ na potvrzení medvídka nečeká.
      if (!cekat) void prikaz.catch(() => console.error(`Medvídek ${id}: smazání paměti se nepodařilo poslat.`));
      const vysledek = cekat ? await prikaz : undefined;
      if (chyby.length) throw chyby[0];
      try { uzivatelProZapis(request, po); } catch { throw nejistePredani(); }
      zaznamenatCinnost(request, { akce: 'vratit', popis: `Medvídek ${po.nazev} vrácen`, zarizeni: id });
      return vysledek ? odlozene(id, vysledek) : po;
    } finally {
      predavani.delete(id);
    }
  }

  app.post<{ Params: { id: string } }>(VRATIT, async (request) =>
    vratit(request, request.params.id, true));

  app.post<{ Params: { id: string } }>(NOVE_DITE, async (request) =>
    vratit(request, request.params.id, false));

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/prikaz', async (request, reply) => {
    const { id } = request.params;
    const { navsteva, ...prikaz } = validBody(Prikaz, request.body);
    if (prikaz.prikaz === 'restart' && request.uzivatel!.role !== 'spravce') return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    const { nazev } = predPrikazem(request, id, navsteva);
    if (!link.pripojeno(id)) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    const { ok, zprava } = await link.prikaz(id, prikaz as PrikazBezId);
    if (!ok && zprava === MEDVIDEK_ODPOJEN) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    // změny nastavení do záznamu činností (najít / začít / ukončit jsou jen úkony)
    const zmena = prikaz.prikaz === 'restart' ? 'restart' : prikaz.prikaz === 'hlasitost' ? `hlasitost ${prikaz.hodnota} %` : null;
    if (ok && zmena) zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', zarizeni: id, popis: `${nazev}: ${zmena}` });
    return { ok, zprava };
  });

  /* ------------------------------------------------- FÁZE 5: vyšetření */

  /** příkaz připojenému medvídkovi + záznam činností; offline 409 a nic se nezapisuje */
  async function poslat(
    request: FastifyRequest, id: string, prikaz: PrikazBezId, akce: AkceCinnosti, popis: string,
  ): Promise<PrikazVysledek> {
    const { nazev } = store.requireDevice(id);
    if (!link.pripojeno(id)) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    const { ok, zprava } = await link.prikaz(id, prikaz);
    if (!ok && zprava === MEDVIDEK_ODPOJEN) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    zaznamenatCinnost(request, { akce, popis: `${nazev}: ${popis}${ok ? '' : ' (nepotvrzeno)'}`, zarizeni: id });
    return { ok, zprava };
  }

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/faze', async (request) => {
    const { id } = request.params;
    const { faze, navsteva } = validBody(Faze, request.body);
    const medvidek = predPrikazem(request, id, navsteva);
    const kroky: readonly string[] = krokyPro(navstevy.aktivni(id)?.vysetreni ?? medvidek.PROCEDURE);
    if (!kroky.includes(faze)) {
      throw new StorageError(400, 'Zkontrolujte zadané hodnoty.', { faze: 'Tento krok do vyšetření dítěte nepatří.' });
    }
    // do návštěvy se krok zapíše, až ho medvídek ohlásí zprávou „faze" (stejně jako po tlačítku K2)
    return poslat(request, id, { prikaz: 'faze', faze: faze as Krok }, 'faze', `krok vyšetření ${KROK_POPIS[faze as Krok]}`);
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/souhrn', async (request) => {
    predPrikazem(request, request.params.id, pouzeNavsteva(request.body));
    return poslat(request, request.params.id, { prikaz: 'souhrn' }, 'souhrn_vyzadan', 'vyžádáno předání pro sestru');
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/rict', async (request) => {
    const { text, hlas, navsteva } = validBody(Rict, request.body);
    predPrikazem(request, request.params.id, navsteva);
    // do záznamu nikdy text zprávy: je to řeč o dítěti
    return poslat(request, request.params.id, { prikaz: 'rict', text, hlas }, 'zprava_diteti',
      `zpráva dítěti (${hlas === 'sestra' ? 'hlas sestry' : 'Hugův hlas'})`);
  });

  /** FÁZE 7: Profil pro HUGO (schválený sestrou) medvídkovi jako config kontext; text nikdy do záznamu činností */
  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/kontext', async (request) => {
    const { id } = request.params;
    const { text, navsteva } = validBody(Kontext, request.body);
    const { nazev } = predPrikazem(request, id, navsteva);
    if (!link.posliConfig(id, { kontext: text })) throw new StorageError(409, MEDVIDEK_ODPOJEN);
    zaznamenatCinnost(request, { akce: 'profil_odeslan', popis: `${nazev}: Profil pro HUGO ${text ? 'odeslán' : 'smazán'}`, zarizeni: id });
    return { ok: true, zprava: '' } satisfies PrikazVysledek;
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/jazyk', async (request) => {
    const { id } = request.params;
    const { jazyk, navsteva } = validBody(ZmenaJazyka, request.body);
    const ulozene = store.patch(id, (nyni) => {
      overitCil(request, nyni);
      overitPrikaz(id, navsteva);
      return { jazyk };
    });
    link.posliConfig(id, { jazyk }); // offline: dostane ho v celé konfiguraci po připojení
    zaznamenatCinnost(request, { akce: 'jazyk', popis: `${ulozene.nazev}: jazyk dítěte ${JAZYK_POPIS[jazyk]}`, zarizeni: id });
    navstevy.upravit(id, { jazyk });
    return ulozene;
  });

  function smazatPamet(request: FastifyRequest, id: string, index?: string) {
    const { navsteva, revize_pameti } = validBody(SmazaniPameti, request.body === undefined ? {} : request.body);
    store.patch(id, (nyni) => {
      uzivatelProZapis(request, nyni);
      overitPrikaz(id, navsteva);
      const viditelny = vPrehledu(nyni, ZMENA_PAMETI);
      if (navsteva === undefined || !nyni.pamet.length || revize_pameti !== revizePameti(viditelny, navsteva)) {
        throw new StorageError(409, ZMENA_PAMETI);
      }
      if (index === undefined) return { pamet: [] };
      const poradi = Number(validBody(z.string().regex(/^\d+$/, 'Neplatný pořadový index.'), index));
      if (poradi >= nyni.pamet.length) throw new StorageError(404, 'Vzpomínka nebyla nalezena.');
      return { pamet: nyni.pamet.filter((_, i) => i !== poradi) };
    });
    const popis = index === undefined ? 'Smazána paměť v Centru' : 'Smazána vzpomínka v Centru';
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis, zarizeni: id });
    return { ok: true };
  }

  app.delete<{ Params: { id: string; index: string } }>('/api/zarizeni/:id/pamet/:index', async (request) =>
    smazatPamet(request, request.params.id, request.params.index));

  app.delete<{ Params: { id: string } }>('/api/zarizeni/:id/pamet', async (request) =>
    smazatPamet(request, request.params.id));
};
