/**
 * FÁZE 7: modul InterSystems IRIS for Health – zápis do FHIR, vektorová paměť, demo data, Profil pro HUGO, Účinek Huga.
 * Bez IRIS (IRIS_ENABLED vypnuto nebo server nedostupný) aplikace běží dál: cesty vrátí prázdno / „nepřipojeno“.
 */
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { HUGO_CS, type IrisStav, type IrisTest, type PacientFhir, type UcinekHuga } from '../../shared/iris.js';
import { Procedura, type Device } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import {
  BEZ_OPRAVNENI, NEPRIHLASEN, ZAMCENO, prihlasenyZPozadavku, requireSpravce, requireUzivatel,
  vidiOddeleni, zaznamenatCinnost, zaznamenatPovinne,
} from '../ucty/pristup.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';
import { bezpecnaUrl, nactiIrisConfig } from './config.js';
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

export function vytvoritIris(v: VolbyIris) {
  const cfg = nactiIrisConfig();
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

  // Podklady smí číst stejná relace, případně kolegyně z oddělení téže čekající nebo probíhající návštěvy.
  // Při pomalé odpovědi se nesmí změnit oprávnění, dítě ani návštěva u vybraného medvídka.
  function pristupKDiteti(request: FastifyRequest, id: string, zarizeni?: string) {
    const puvodni = zarizeni ? v.kniha.aktivni(zarizeni)?.id : undefined;
    const nabidka = vyberPacienta.nabidnut(request.relaceId, id);
    const jineDite = () => new StorageError(409, 'Vyberte dítě znovu v nemocničním systému.');
    const overit = (dite?: PacientFhir | null) => {
      if (dite === null) {
        vyberPacienta.zapomenout(request.relaceId, id);
        return;
      }
      const { uzivatel } = overitRelaci(request);
      if (zarizeni) {
        const dev = v.zarizeni(zarizeni);
        if (!dev || !proOddeleni(dev.oddeleni) || !vidiOddeleni(uzivatel, dev.oddeleni)) {
          throw new StorageError(403, BEZ_OPRAVNENI);
        }
        const ted = v.kniha.aktivni(zarizeni);
        if (ted?.id !== puvodni || (ted && ted.fhir_patient !== id)) throw jineDite();
      }
      if (nabidka) {
        if (!vyberPacienta.nabidnut(request.relaceId, id)) throw jineDite();
        if (dite) vyberPacienta.overitCteni(request.relaceId, dite);
        return;
      }
      const navstevy = [...Object.values(v.kniha.aktivniVsechny()), ...v.kniha.vse('ceka')];
      const souhlasi = navstevy.some((n) => proOddeleni(n.oddeleni) && vidiOddeleni(uzivatel, n.oddeleni)
        && n.fhir_patient === id && !n.anonymizovano
        && (!dite || (n.dite_jmeno.trim() === dite.jmeno.trim() && n.dite_vek.trim() === String(dite.vek ?? ''))));
      if (!souhlasi) throw jineDite();
    };
    overit();
    return overit;
  }
  const upozorneni = () => v.upozorneni().filter((u) => !u.domov && !u.predchozi && proOddeleni(u.oddeleni));
  const klient = new FhirKlient(() => cfg);
  const sql = new IrisSql(() => cfg);
  const pamet = new VektorovaPamet(sql);
  const sync = new FhirSync({
    klient, zapnuto, dataDir: v.dataDir, vektory: pamet,
    cil: cfg.oddeleni ? [cfg.oddeleni, cfg.fhirUrl, cfg.namespace] : undefined,
    navstevy: () => v.kniha.vse().filter((n) => proOddeleni(n.oddeleni)), upozorneni, zarizeni: v.zarizeni,
  });
  v.kniha.nastavStavFhir((id, oddeleni) => (zapnuto() && proOddeleni(oddeleni) ? sync.stavNavstevy(id) : undefined));
  const odhlasit = v.onChange(() => { if (zapnuto()) sync.zmeneno(); });

  const stav: { fhir: IrisStav['fhir']; sql: IrisStav['sql']; vektory: IrisStav['vektory'] } = {
    fhir: { ok: false }, sql: { ok: false }, vektory: { ok: false, model: MODEL, dimenze: DIMENZE },
  };

  async function otestovat(): Promise<IrisTest> {
    const t0 = Date.now();
    let fhir: IrisTest['fhir'];
    try {
      await klient.metadata();
      fhir = { ok: true, zprava: 'Server FHIR odpovídá.', ms: Date.now() - t0 };
      stav.fhir = { ok: true, overeno: new Date().toISOString() };
    } catch {
      fhir = { ok: false, zprava: 'Server FHIR neodpovídá. Zkontrolujte adresu a přístupové údaje.' };
      stav.fhir = { ok: false, chyba: fhir.zprava, overeno: new Date().toISOString() };
    }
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

  // když je IRIS zapnutý: po startu a pak každou minutu ověřit spojení a dohnat frontu
  const kontrola = setInterval(() => { if (zapnuto()) { void otestovat().then(() => sync.soulad()).catch(() => undefined); } }, 60_000);
  const prvni = setTimeout(() => { if (zapnuto()) void otestovat().then(() => sync.soulad()).catch(() => undefined); }, 3000);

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
      zapnuto: zapnuto(), demo: cfg.demo, fhir_url: bezpecnaUrl(cfg.fhirUrl), fhir: stav.fhir, sql: stav.sql, vektory: stav.vektory,
      fronta: sync.fronty(), operace: sync.operace(),
    }));

    app.post('/api/iris/test', { onRequest: requireSpravce }, async (request) => {
      vypnuto();
      const t = await otestovat();
      zaznamenatCinnost(request, { akce: 'iris_test', popis: `Test IRIS: FHIR ${t.fhir.ok ? 'OK' : 'chyba'}, SQL ${t.sql.ok ? 'OK' : 'chyba'}` });
      return t;
    });

    app.post('/api/iris/seed', { onRequest: requireSpravce }, async (request) => {
      if (!cfg.demo) throw new StorageError(403, 'Ukázková data lze přidat jen do místní zkušební databáze.');
      vypnuto();
      const r = await naplnitDemoData(klient, stav.sql.ok ? pamet : await sql.sql('SELECT 1').then(() => pamet, () => null));
      try { await v.demoUceni?.(); } catch { /* lekce jsou bonus, FHIR data už jsou zapsaná */ }
      zaznamenatCinnost(request, { akce: 'iris_seed', popis: r.uz_bylo ? 'Demo data v IRIS už byla' : `Demo data do IRIS: ${r.pacientu} dětí, ${r.souhrnu} souhrnů` });
      return r;
    });

    app.post<{ Params: { id: string } }>('/api/iris/operace/:id/znovu', { onRequest: requireSpravce }, async (request) => {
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

    const HistorieReq = z.object({ patient: IdPacienta }).strict();
    app.post('/api/iris/historie', async (request) => {
      vypnuto();
      const { patient } = validBody(HistorieReq, request.body);
      const overit = pristupKDiteti(request, patient);
      zaznamenatPovinne(request, { akce: 'iris_historie', popis: 'Předchozí návštěvy z nemocničního systému' });
      const navstevy = await historieZFhir(klient, patient, overit);
      overit();
      return navstevy;
    });

    const ProfilReq = z.object({ patient: IdPacienta, zarizeni: z.string().min(1).max(40).optional(), vysetreni: Procedura.optional() }).strict();
    app.post('/api/iris/profil', async (request) => {
      vypnuto();
      const { patient, zarizeni, vysetreni } = validBody(ProfilReq, request.body);
      const overit = pristupKDiteti(request, patient, zarizeni);
      const dev = zarizeni ? v.zarizeni(zarizeni) : undefined;
      zaznamenatPovinne(request, { akce: 'iris_profil', popis: 'Návrh profilu z nemocničního systému' });
      const volba = vysetreni ?? dev?.PROCEDURE ?? (cfg.demo ? undefined : '');
      const podklady = await nactiPodklady(klient, stav.sql.ok ? pamet : null, patient, volba, overit);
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
      sync.zastavit();
      sql.zastavit();
    },
  };
}
