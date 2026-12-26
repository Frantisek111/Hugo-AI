/** V nemocnici čteme FHIR. Průběžný zápis, SQL i vektory patří do místní ukázky se smyšlenými daty. */
import path from 'node:path';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HUGO_CS, type IrisStav, type IrisTest, type PacientFhir, type ProfilRequest, type UcinekHuga } from '../../shared/iris.js';
import { Procedura, type Device } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import {
  BEZ_OPRAVNENI, NEPRIHLASEN, ZAMCENO, prihlasenyZPozadavku, requireSpravce, requireUzivatel,
  vidiOddeleni, zaznamenatCinnost, zaznamenatPovinne,
} from '../ucty/pristup.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';
import { bezpecnaUrl, nactiIrisConfig, type IrisConfig } from './config.js';
import { FhirChyba, FhirKlient } from './fhir.js';
import { ucinekZFhir } from './ucinek.js';
import { historieZFhir, nactiPodklady, sestavitProfil } from './profil.js';
import { naplnitDemoData } from './seed.js';
import { IrisSql } from './sidecar.js';
import { FhirSync } from './sync.js';
import { DIMENZE, MODEL, VektorovaPamet } from './vektory.js';
import { bezPacientu, DotazPacienta, vyhledatPacienty } from './vyhledani.js';
import { VyberPacienta } from './vyber.js';

export interface VolbyIris {
  dataDir: string;
  kniha: KnihaNavstev;
  upozorneni: () => Upozorneni[];
  zarizeni: (id: string) => Device | undefined;
  onChange: (f: () => void) => unknown;
  /** FÁZE 10: „Naplnit demo data“ přidá i demo hodnocení rozhovorů (učení Huga) */
  demoUceni?: () => unknown;
}

const IdPacienta = z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9\-.]{1,64}$/, 'Neplatný identifikátor pacienta.');

export function vytvoritIris(v: VolbyIris, cfg: IrisConfig = nactiIrisConfig()) {
  const vyberPacienta = new VyberPacienta(cfg);
  const zapnuto = () => cfg.zapnuto;
  const proOddeleni = (oddeleni?: string) => !cfg.oddeleni || cfg.oddeleni === oddeleni;
  function overitRelaci(request: FastifyRequest, oddeleni?: string) {
    const p = prihlasenyZPozadavku(request);
    if (!p || p.relace.id !== request.relaceId || p.uzivatel.id !== request.uzivatel?.id) {
      throw new StorageError(401, NEPRIHLASEN);
    }
    if (p.relace.zamceno) throw new StorageError(423, ZAMCENO);
    if (p.uzivatel.musi_zmenit_heslo || (cfg.oddeleni && !vidiOddeleni(p.uzivatel, cfg.oddeleni))
        || (oddeleni && !vidiOddeleni(p.uzivatel, oddeleni))) throw new StorageError(403, BEZ_OPRAVNENI);
    return p;
  }

  // Novou volbu lze použít jen ve stejném odemčení. Otevřenou návštěvu smí převzít i kolega.
  // Nabídka ze sousední karty nesmí nahradit ověření pacienta původní návštěvy.
  function pristupKDiteti(request: FastifyRequest, { patient: id, zarizeni, navsteva, fhir_vyber }: ProfilRequest) {
    const jineDite = () => new StorageError(409, navsteva
      ? 'Dítě u této návštěvy nelze ověřit. Zkontrolujte návštěvu a údaje v nemocničním systému.'
      : 'Vyberte dítě znovu v nemocničním systému.');
    if (Boolean(navsteva) === Boolean(fhir_vyber)) throw jineDite();
    const puvodni = zarizeni ? v.kniha.aktivni(zarizeni)?.id : undefined;
    const umisteni = navsteva ? v.kniha.podleId(navsteva)?.zarizeni : undefined;
    const overit = (dite?: PacientFhir | null) => {
      if (dite === null) {
        if (vyberPacienta.platnyVyber(request.relaceId, id, fhir_vyber)) vyberPacienta.zapomenout(request.relaceId, id);
        return;
      }
      const { uzivatel } = overitRelaci(request);
      if (zarizeni) {
        const dev = v.zarizeni(zarizeni);
        if (!dev || !proOddeleni(dev.oddeleni) || !vidiOddeleni(uzivatel, dev.oddeleni)) {
          throw new StorageError(403, BEZ_OPRAVNENI);
        }
        const ted = v.kniha.aktivni(zarizeni);
        if (ted?.id !== puvodni || (ted && (ted.id !== navsteva || ted.fhir_patient !== id))) throw jineDite();
      }
      if (!navsteva) {
        if (!vyberPacienta.platnyVyber(request.relaceId, id, fhir_vyber)) throw jineDite();
        if (dite) vyberPacienta.overitCteni(request.relaceId, dite);
        return;
      }
      const n = v.kniha.podleId(navsteva);
      if (!n || n.konec !== null || n.anonymizovano || n.fhir_patient !== id || n.zarizeni !== umisteni
        || !proOddeleni(n.oddeleni) || !vidiOddeleni(uzivatel, n.oddeleni)
        || (n.zarizeni && ((zarizeni && n.zarizeni !== zarizeni) || v.kniha.aktivni(n.zarizeni)?.id !== n.id))
        || !vyberPacienta.souhlasi(v.kniha.vazba(n.id), id, dite)
        || (dite && (n.dite_jmeno.trim() !== dite.jmeno.trim() || n.dite_vek.trim() !== String(dite.vek ?? '')))) throw jineDite();
    };
    overit();
    return overit;
  }
  const upozorneni = () => v.upozorneni().filter((u) => !u.domov && !u.predchozi && proOddeleni(u.oddeleni));
  const klient = new FhirKlient(() => cfg);
  // Načtení fronty už pracuje s citlivým obsahem. Mimo ukázku ji vůbec neotvíráme.
  const ukazka = zapnuto() && cfg.demo === true;
  const sql = ukazka ? new IrisSql(() => cfg) : undefined;
  const pamet = sql && new VektorovaPamet(sql);
  const sync = pamet && new FhirSync({
    klient, zapnuto: () => ukazka, dataDir: path.join(v.dataDir, 'iris-ukazka'), vektory: pamet,
    cil: ['ukazka', cfg.oddeleni ?? '', cfg.fhirUrl, cfg.namespace],
    navstevy: () => v.kniha.vse().filter((n) => proOddeleni(n.oddeleni)), upozorneni, zarizeni: v.zarizeni,
  });
  v.kniha.nastavStavFhir((id, oddeleni, zacatek) => proOddeleni(oddeleni) ? sync?.stavNavstevy(id, zacatek) : undefined);
  const odhlasit = sync && v.onChange(() => sync.zmeneno());

  const stav: { fhir: IrisStav['fhir']; sql: IrisStav['sql']; vektory: IrisStav['vektory'] } = {
    fhir: { ok: false }, sql: { ok: false }, vektory: { ok: false, model: MODEL, dimenze: DIMENZE },
  };

  async function otestovat(): Promise<IrisTest> {
    const t0 = Date.now();
    let fhir: IrisTest['fhir'];
    try {
      await klient.metadata();
      fhir = { ok: true, zprava: 'Server FHIR odpovídá.', ms: Date.now() - t0 };
      stav.fhir = { ok: true, overeno: new Date().toISOString(), ms: fhir.ms };
    } catch {
      fhir = { ok: false, zprava: 'Server FHIR neodpovídá. Zkontrolujte adresu a přístupové údaje.' };
      stav.fhir = { ok: false, chyba: fhir.zprava, overeno: new Date().toISOString() };
    }
    if (!sql || !pamet) return { fhir };
    const t1 = Date.now();
    let sqlTest: IrisTest['sql'];
    try {
      await sql.sql('SELECT 1');
      sqlTest = { ok: true, zprava: 'SQL (oficiální ovladač) odpovídá.', ms: Date.now() - t1 };
      stav.sql = { ok: true };
      try {
        stav.vektory = { ok: true, model: MODEL, dimenze: DIMENZE, zaznamu: await pamet.pocet() };
      } catch {
        stav.vektory = { ok: false, model: MODEL, dimenze: DIMENZE, chyba: 'Vektorová paměť není dostupná.' };
      }
    } catch {
      sqlTest = { ok: false, zprava: 'Spojení SQL se nezdařilo. Zkontrolujte službu IRIS a ovladač Pythonu.' };
      stav.sql = { ok: false, chyba: sqlTest.zprava };
      stav.vektory = { ok: false, model: MODEL, dimenze: DIMENZE };
    }
    return { fhir, sql: sqlTest };
  }

  // V nemocničním režimu navážeme spojení až na žádost přihlášeného uživatele.
  const dohnatUkazku = () => { void otestovat().then(() => sync?.soulad()).catch(() => undefined); };
  const kontrola = sync ? setInterval(dohnatUkazku, 60_000) : undefined;
  const prvni = sync ? setTimeout(dohnatUkazku, 3000) : undefined;

  const routes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error, _request, reply) => {
      if (error instanceof FhirChyba) {
        return reply.code(502).send({ chyba: 'Údaje z nemocničního systému nelze ověřit. Zkuste to znovu.' });
      }
      sendApiError(error, reply);
    });
    app.addHook('onRequest', async (request, reply) => {
      reply.header('Cache-Control', 'no-store');
      const odmitnuto = await requireUzivatel(request, reply);
      if (odmitnuto || reply.sent) return odmitnuto;
      if (cfg.oddeleni && !vidiOddeleni(request.uzivatel!, cfg.oddeleni)) {
        return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
      }
    });

    const vypnuto = () => { if (!zapnuto()) throw new StorageError(409, 'Integrace s IRIS je vypnutá (IRIS_ENABLED v .env).'); };

    app.get('/api/iris/stav', { onRequest: requireSpravce }, async (): Promise<IrisStav> => ({
      zapnuto: zapnuto(), demo: ukazka, oddeleni: cfg.oddeleni, rezim: !zapnuto() ? 'vypnuto' : ukazka ? 'ukazka' : 'cteni',
      fhir_url: zapnuto() ? bezpecnaUrl(cfg.fhirUrl) : '', fhir: stav.fhir, sql: stav.sql, vektory: stav.vektory,
      fronta: sync?.fronty() ?? { cekajici: 0, chybne: 0 }, operace: sync?.operace() ?? [],
    }));

    app.post('/api/iris/test', { onRequest: requireSpravce }, async (request) => {
      vypnuto();
      const t = await otestovat();
      if (overitRelaci(request).uzivatel.role !== 'spravce') throw new StorageError(403, BEZ_OPRAVNENI);
      const vysledek = (ok: boolean) => ok ? 'odpovídá' : 'neodpovídá';
      zaznamenatCinnost(request, { akce: 'iris_test', popis: `Test FHIR – ${vysledek(t.fhir.ok)}` + (t.sql ? `, SQL ${vysledek(t.sql.ok)}` : '') });
      return t;
    });

    app.post('/api/iris/seed', { onRequest: requireSpravce }, async (request) => {
      if (!ukazka || !sql || !pamet) throw new StorageError(403, 'Ukázková data lze přidat jen do místní zkušební databáze.');
      vypnuto();
      const r = await naplnitDemoData(klient, stav.sql.ok ? pamet : await sql.sql('SELECT 1').then(() => pamet, () => null));
      try { await v.demoUceni?.(); } catch { /* lekce jsou bonus, FHIR data už jsou zapsaná */ }
      zaznamenatCinnost(request, { akce: 'iris_seed', popis: r.uz_bylo ? 'Demo data v IRIS už byla' : `Demo data do IRIS: ${r.pacientu} dětí, ${r.souhrnu} souhrnů` });
      return r;
    });

    app.post<{ Params: { id: string } }>('/api/iris/operace/:id/znovu', { onRequest: requireSpravce }, async (request) => {
      if (!sync) throw new StorageError(403, 'Opakování zápisu je dostupné jen v místní ukázce.');
      const op = sync.znovu(request.params.id);
      if (!op) throw new StorageError(404, 'Operace už ve frontě není (mezitím se odeslala).');
      zaznamenatCinnost(request, { akce: 'fhir_znovu', popis: `FHIR ${op.typ}: znovu odesláno` });
      return op;
    });

    // Starý klient posílal jméno nebo identifikátor v URL. Ponecháme jen kontrolu oprávnění a návod k obnově.
    const obnovit = async () => { throw new StorageError(410, 'Obnovte stránku Centra a vyberte dítě znovu.'); };
    app.get('/api/iris/pacienti', obnovit);
    app.get('/api/iris/pacienti/:id/historie', obnovit);

    app.post('/api/iris/pacienti', async (request) => {
      const dotaz = validBody(DotazPacienta, request.body);
      if (!zapnuto() || (dotaz.oddeleni && !proOddeleni(dotaz.oddeleni))) return bezPacientu(false);
      if (!cfg.demo && !dotaz.hledat) return bezPacientu(true);
      const overit = () => overitRelaci(request, dotaz.oddeleni);
      overit();
      zaznamenatPovinne(request, { akce: 'iris_hledani', popis: 'Vyhledání dítěte v nemocničním systému' });
      const vysledek = await vyhledatPacienty(klient, dotaz, !!cfg.demo, new Date(), overit);
      overit();
      return { ...vysledek, pacienti: vyberPacienta.nabidnout(request.relaceId, vysledek.pacienti) };
    });

    const HistorieReq = z.object({
      patient: IdPacienta, navsteva: z.string().uuid().optional(), fhir_vyber: z.string().uuid().optional(),
    }).strict();
    app.post('/api/iris/historie', async (request) => {
      vypnuto();
      const dotaz = validBody(HistorieReq, request.body);
      const overit = pristupKDiteti(request, dotaz);
      zaznamenatPovinne(request, { akce: 'iris_historie', popis: 'Předchozí návštěvy z nemocničního systému' });
      const navstevy = await historieZFhir(klient, dotaz.patient, overit);
      overit();
      return navstevy;
    });

    const ProfilReq = HistorieReq.extend({ zarizeni: z.string().min(1).max(40).optional(), vysetreni: Procedura.optional() });
    app.post('/api/iris/profil', async (request) => {
      vypnuto();
      const dotaz = validBody(ProfilReq, request.body);
      const { patient, zarizeni, vysetreni } = dotaz;
      const overit = pristupKDiteti(request, dotaz);
      const dev = zarizeni ? v.zarizeni(zarizeni) : undefined;
      zaznamenatPovinne(request, { akce: 'iris_profil', popis: 'Návrh profilu z nemocničního systému' });
      const volba = vysetreni ?? dev?.PROCEDURE ?? (cfg.demo ? undefined : '');
      const podklady = await nactiPodklady(klient, stav.sql.ok && pamet ? pamet : null, patient, volba, overit);
      overit();
      const profil = await sestavitProfil(podklady);
      overit();
      return profil;
    });

    app.get('/api/iris/ucinek', async (request): Promise<UcinekHuga> => {
      // bez IRIS prázdná odpověď (ne 409): Výsledky sekci jen skryjí, bez chyby v konzoli
      if (!zapnuto()) return { zdroj: 'fhir', deti: 0, vyresene_prosby: 0, podle_vysetreni: [] };
      const vse = await klient.hledatVse('Observation', {
        code: `${HUGO_CS}|fear-before,${HUGO_CS}|fear-after`, _count: '1000', _include: 'Observation:encounter',
      });
      overitRelaci(request);
      return ucinekZFhir(vse, upozorneni().filter((u) => u.prosba && u.stav === 'vyreseno').length);
    });
  };

  return {
    routes,
    vyberPacienta,
    sync,
    zastavit: () => {
      clearTimeout(prvni);
      clearInterval(kontrola);
      if (typeof odhlasit === 'function') odhlasit();
      sync?.zastavit();
      sql?.zastavit();
    },
  };
}
