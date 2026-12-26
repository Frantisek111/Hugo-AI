/**
 * FÁZE 7: modul InterSystems IRIS for Health – zápis do FHIR, vektorová paměť, demo data, Profil pro HUGO, Účinek Huga.
 * Bez IRIS (IRIS_ENABLED vypnuto nebo server nedostupný) aplikace běží dál: cesty vrátí prázdno / „nepřipojeno“.
 */
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { HUGO_CS, type IrisStav, type IrisTest, type PacientFhir, type UcinekHuga } from '../../shared/iris.js';
import { Procedura, type Device } from '../../shared/schema.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { sendApiError } from '../routes/stav.js';
import { StorageError, validBody } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireSpravce, requireUzivatel, vidiOddeleni, zaznamenatCinnost } from '../ucty/pristup.js';
import type { KnihaNavstev } from '../vysetreni/kniha.js';
import { bezpecnaUrl, nactiIrisConfig } from './config.js';
import { FhirKlient, type Zdroj } from './fhir.js';
import { filtrDeti, historieZFhir, nactiPodklady, pacientZFhir, sestavitProfil } from './profil.js';
import { naplnitDemoData } from './seed.js';
import { IrisSql } from './sidecar.js';
import { FhirSync } from './sync.js';
import { DIMENZE, MODEL, VektorovaPamet } from './vektory.js';
import { VyberPacienta } from './vyber.js';

export interface VolbyIris {
  dataDir: string;
  kniha: KnihaNavstev;
  upozorneni: () => Upozorneni[];
  zarizeni: (id: string) => Device | undefined;
  onChange: (f: () => void) => unknown;
  /** FÁZE 10: „Naplnit demo data“ přidá i demo hodnocení rozhovorů (učení Huga) */
  demoUceni?: () => unknown;
  /** FÁZE 10: co u dítěte minule nefungovalo (pro profil) */
  coNefungovalo?: (patient: string, oddeleni?: string) => string[];
}

const kodHugo = (k: unknown) => (k as { coding?: { system?: string; code?: string }[] } | undefined)?.coding?.find((c) => c.system === HUGO_CS)?.code;
const IdPacienta = z.string().regex(/^(?!\.{1,2}$)[A-Za-z0-9\-.]{1,64}$/, 'Neplatný identifikátor pacienta.');

export function vytvoritIris(v: VolbyIris) {
  const cfg = nactiIrisConfig();
  const vyberPacienta = new VyberPacienta(cfg);
  const zapnuto = () => cfg.zapnuto;
  const proOddeleni = (oddeleni?: string) => !cfg.oddeleni || cfg.oddeleni === oddeleni;
  // Nový výběr patří relaci, návštěva v čekárně nebo na oddělení také další sloužící sestře.
  function overitPristup(relace: string | undefined, id: string) {
    if (vyberPacienta.nabidnut(relace, id)) return;
    const maPacienta = (n: { oddeleni: string; fhir_patient?: string }) => proOddeleni(n.oddeleni) && n.fhir_patient === id;
    if (Object.values(v.kniha.aktivniVsechny()).some(maPacienta) || v.kniha.vse('ceka').some(maPacienta)) return;
    throw new StorageError(409, 'Vyberte dítě znovu v nemocničním systému.');
  }
  const upozorneni = () => v.upozorneni().filter((u) => proOddeleni(u.oddeleni));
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
    app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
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

    app.get<{ Querystring: { hledat?: string } }>('/api/iris/pacienti', async (request): Promise<PacientFhir[]> => {
      if (!zapnuto()) return [];
      const hledat = String(request.query.hledat ?? '').trim().slice(0, 40);
      try {
        const [pacienti, zadosti, souhrny] = await Promise.all([
          // jen děti: dospělí pacienti nemocnice (např. testovací data Synthea) do „Vydat“ nepatří
          klient.hledat('Patient', { ...(hledat ? { name: hledat } : {}), birthdate: filtrDeti(), _count: '30', _sort: 'given' }),
          klient.hledat('ServiceRequest', { status: 'active', _count: '200' }),
          klient.hledat('DocumentReference', { type: `${HUGO_CS}|predavaci-souhrn`, _count: '500' }),
        ]);
        const deti = pacienti.filter((p) => p.resourceType === 'Patient' && IdPacienta.safeParse(p.id).success).map((p) => {
          const patri = (z: Zdroj) => (z.subject as { reference?: string } | undefined)?.reference === `Patient/${p.id}`;
          const aktivni = zadosti.filter((z) => patri(z) && z.resourceType === 'ServiceRequest' && z.status === 'active');
          return pacientZFhir(p, {
            vysetreni: aktivni.length === 1 ? kodHugo(aktivni[0].code) : undefined,
            vracejici: souhrny.some((d) => patri(d) && d.resourceType === 'DocumentReference' && kodHugo(d.type) === 'predavaci-souhrn'),
          });
        });
        return vyberPacienta.nabidnout(request.relaceId, deti);
      } catch {
        return []; // IRIS nedostupný: aplikace jede dál bez personalizace
      }
    });

    app.get<{ Params: { id: string } }>('/api/iris/pacienti/:id/historie', async (request) => {
      vypnuto();
      const patient = validBody(IdPacienta, request.params.id);
      overitPristup(request.relaceId, patient);
      return historieZFhir(klient, patient);
    });

    const ProfilReq = z.object({ patient: IdPacienta, zarizeni: z.string().max(40).optional(), vysetreni: Procedura.optional() }).strict();
    app.post('/api/iris/profil', async (request, reply) => {
      vypnuto();
      const { patient, zarizeni, vysetreni } = validBody(ProfilReq, request.body);
      const dev = zarizeni ? v.zarizeni(zarizeni) : undefined;
      if (zarizeni && (!dev || !proOddeleni(dev.oddeleni) || !vidiOddeleni(request.uzivatel!, dev.oddeleni))) {
        return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
      }
      overitPristup(request.relaceId, patient);
      const podklady = await nactiPodklady(klient, stav.sql.ok ? pamet : null, patient, vysetreni ?? dev?.PROCEDURE);
      // FÁZE 10: co u něj minule nefungovalo (z hodnocení rozhovorů)
      Object.assign(podklady, { nefungovalo: v.coNefungovalo?.(patient, cfg.oddeleni) ?? [] });
      return sestavitProfil(podklady);
    });

    app.get('/api/iris/ucinek', async (): Promise<UcinekHuga> => {
      // bez IRIS prázdná odpověď (ne 409): Výsledky sekci jen skryjí, bez chyby v konzoli
      if (!zapnuto()) return { zdroj: 'fhir', deti: 0, vyresene_prosby: 0, podle_vysetreni: [] };
      const vse = await klient.hledat('Observation', {
        code: `${HUGO_CS}|fear-before,${HUGO_CS}|fear-after`, _count: '1000', _include: 'Observation:encounter',
      });
      const encs = new Map(vse.filter((z) => z.resourceType === 'Encounter').map((e) => [e.id!, kodHugo((e.type as unknown[] | undefined)?.[0]) ?? 'jine']));
      const pary = new Map<string, { vysetreni: string; pred?: number; po?: number; subjekt?: string }>();
      for (const o of vse.filter((z) => z.resourceType === 'Observation')) {
        const enc = (o.encounter as { reference?: string } | undefined)?.reference?.split('/')[1];
        if (!enc || typeof o.valueInteger !== 'number') continue;
        const p = pary.get(enc) ?? { vysetreni: encs.get(enc) ?? 'jine', subjekt: (o.subject as { reference?: string } | undefined)?.reference };
        if (kodHugo(o.code) === 'fear-before') p.pred = o.valueInteger; else p.po = o.valueInteger;
        pary.set(enc, p);
      }
      const skupiny = new Map<string, { pocet: number; pred: number[]; po: number[] }>();
      for (const p of pary.values()) {
        if (p.pred === undefined || p.po === undefined) continue;
        const s = skupiny.get(p.vysetreni) ?? { pocet: 0, pred: [], po: [] };
        s.pocet++; s.pred.push(p.pred); s.po.push(p.po);
        skupiny.set(p.vysetreni, s);
      }
      const prumer = (a: number[]) => (a.length ? Math.round((a.reduce((x, y) => x + y, 0) / a.length) * 10) / 10 : null);
      return {
        zdroj: 'fhir',
        deti: [...pary.values()].filter((p) => p.pred !== undefined && p.po !== undefined).length,
        vyresene_prosby: upozorneni().filter((u) => u.prosba && u.stav === 'vyreseno').length,
        podle_vysetreni: [...skupiny.entries()].map(([vys, s]) => ({ vysetreni: vys, pocet: s.pocet, prumer_pred: prumer(s.pred), prumer_po: prumer(s.po) })),
      };
    });
  };

  /** FÁZE 10: hodnocení rozhovoru do HUGO.Pamet (jen když IRIS běží) */
  async function doPameti(z: { patient: string; vysetreni: string; text: string; oddeleni?: string }): Promise<void> {
    if (!zapnuto() || !proOddeleni(z.oddeleni)) return;
    await pamet.vlozit({ patient: z.patient, vysetreni: z.vysetreni, druh: 'hodnoceni', text: z.text });
  }

  return {
    routes,
    vyberPacienta,
    sync,
    doPameti,
    zastavit: () => {
      clearTimeout(prvni);
      clearInterval(kontrola);
      if (typeof odhlasit === 'function') odhlasit();
      sync.zastavit();
      sql.zastavit();
    },
  };
}
