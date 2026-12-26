/** Klient FHIR R4 pro IRIS. Do hlášení nepatří adresa dotazu ani obsah odpovědi. */
import { isDeepStrictEqual } from 'node:util';
import { HUGO_CS } from '../../shared/iris.js';
import type { IrisConfig } from './config.js';

export type Zdroj = { resourceType: string; id?: string; [k: string]: unknown };
export interface Bundle {
  resourceType: 'Bundle';
  type?: string;
  entry?: { resource?: Zdroj; response?: { location?: string; status?: string } }[];
  total?: number;
}

export class FhirChyba extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const LIMIT_MS = 10_000;
const MAX_STRAN = 20;
const MAX_ZAZNAMU = 10_000;
const MAX_ODPOVED = 8 * 1024 * 1024;
const MAX_CELKEM = 32 * 1024 * 1024;
const NEPLATNE = 'Server FHIR vrátil neplatnou odpověď.';
const NEUPLNE = 'Server FHIR nevrátil úplné výsledky. Přehled nelze sestavit.';
const PRILIS = 'Výsledek dotazu FHIR je příliš velký. Zpřesněte výběr.';
const objekt = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const typZdroje = (x: unknown): x is string => typeof x === 'string' && /^[A-Z][a-zA-Z0-9]{0,63}$/.test(x);
const idFhir = (x: unknown): x is string => typeof x === 'string' && /^(?!\.{1,2}$)[A-Za-z0-9.-]{1,64}$/.test(x);

function over(ok: unknown, zprava = NEPLATNE): asserts ok {
  if (!ok) throw new FhirChyba(zprava, 502);
}

function jeZdroj(x: unknown): x is Zdroj {
  return objekt(x) && typZdroje(x.resourceType) && (x.id === undefined || idFhir(x.id));
}

function ukazka(z: Zdroj): boolean {
  if (z.meta === undefined) return false;
  over(objekt(z.meta));
  const tagy = z.meta.tag;
  if (tagy === undefined) return false;
  over(Array.isArray(tagy) && tagy.every((t) => objekt(t)
    && (t.system === undefined || typeof t.system === 'string') && (t.code === undefined || typeof t.code === 'string')));
  return tagy.some((t) => t.system === HUGO_CS && t.code === 'demo');
}

interface Dotaz {
  zaklad: URL;
  autorizace: string;
  demo: boolean;
  signal: AbortSignal;
  zbyva: number;
}

/** Měříme i skutečná data po rozbalení, protože Content-Length může chybět nebo popisovat komprimované tělo. */
async function obsah(r: Response, d: Dotaz): Promise<unknown> {
  const max = Math.min(d.zbyva, MAX_ODPOVED);
  if (Number(r.headers.get('content-length')) > max) {
    void r.body?.cancel().catch(() => undefined);
    throw new FhirChyba(PRILIS, 502);
  }
  if (!r.body) return undefined;
  const cteni = r.body.getReader();
  const zastav = () => { void cteni.cancel().catch(() => undefined); };
  d.signal.addEventListener('abort', zastav, { once: true });
  const casti: Uint8Array[] = [];
  let delka = 0;
  try {
    while (true) {
      const { done, value } = await cteni.read();
      d.signal.throwIfAborted();
      if (done) break;
      delka += value.byteLength;
      if (delka > max) {
        zastav();
        throw new FhirChyba(PRILIS, 502);
      }
      casti.push(value);
    }
    d.zbyva -= delka;
  } finally {
    d.signal.removeEventListener('abort', zastav);
    cteni.releaseLock();
  }
  if (!delka) return undefined;
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(casti)));
  } catch {
    throw new FhirChyba(NEPLATNE, 502);
  }
}

/** Odkaz může obsahovat citlivé údaje. Soukromé hledání využije pouze informaci o jeho přítomnosti. */
function odkazDalsi(link: unknown): string | undefined {
  if (link === undefined) return;
  over(Array.isArray(link));
  let dalsi: string | undefined;
  for (const l of link) {
    over(objekt(l) && typeof l.relation === 'string' && typeof l.url === 'string' && l.url.length > 0);
    if (l.relation !== 'next') continue;
    over(!dalsi && l.url.length <= 8192 && !/[\s\\#]/.test(l.url) && !l.url.startsWith('//'), NEUPLNE);
    dalsi = l.url;
  }
  return dalsi;
}

/** Parametry další stránky určuje server. Přístupové údaje smějí jen na tutéž cestu vyhledávání. */
function dalsiStrana(link: unknown, aktualni: URL): URL | undefined {
  const odkaz = odkazDalsi(link);
  if (!odkaz) return;
  over(!/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(odkaz.split('?')[0]), NEUPLNE);
  let dalsi: URL;
  try { dalsi = new URL(odkaz, aktualni); } catch { throw new FhirChyba(NEUPLNE, 502); }
  over(dalsi.origin === aktualni.origin && dalsi.pathname === aktualni.pathname
    && !dalsi.username && !dalsi.password && dalsi.search, NEUPLNE);
  return dalsi;
}

interface Strana { zaznamy: Zdroj[]; dalsi: boolean }

export class FhirKlient {
  constructor(private readonly cfg: () => IrisConfig, private readonly fetchFn: typeof fetch = fetch) {}

  /** Jediný cíl a společná lhůta pro celý dotaz včetně všech stran. */
  private async dotaz<T>(proved: (d: Dotaz) => Promise<T>): Promise<T> {
    const rizeni = new AbortController();
    let casovac: ReturnType<typeof setTimeout> | undefined;
    try {
      const c = this.cfg();
      const zaklad = new URL(c.fhirUrl.replace(/\/+$/, '') + '/');
      over(['https:', 'http:'].includes(zaklad.protocol) && !zaklad.username && !zaklad.password && !zaklad.search && !zaklad.hash);
      const autorizace = 'Basic ' + Buffer.from(c.user + ':' + c.pass).toString('base64');
      const lhuta = new Promise<never>((_, odmitni) => {
        casovac = setTimeout(() => {
          rizeni.abort();
          odmitni(rizeni.signal.reason);
        }, LIMIT_MS);
      });
      return await Promise.race([proved({
        zaklad, autorizace, demo: c.demo === true, signal: rizeni.signal, zbyva: MAX_CELKEM,
      }), lhuta]);
    } catch (e) {
      const pozde = rizeni.signal.aborted || (objekt(e) && (e.name === 'TimeoutError' || e.name === 'AbortError'));
      rizeni.abort();
      if (e instanceof FhirChyba) throw e;
      throw new FhirChyba(pozde ? 'FHIR server neodpověděl včas.' : 'FHIR server není dostupný.', 0);
    } finally {
      clearTimeout(casovac);
    }
  }

  private async pozadavek(d: Dotaz, url: URL, metoda = 'GET', telo?: unknown): Promise<unknown> {
    d.signal.throwIfAborted();
    const hlavicky: Record<string, string> = { Accept: 'application/fhir+json', Authorization: d.autorizace };
    const formular = telo instanceof URLSearchParams;
    const cteni = metoda === 'GET' || formular;
    if (telo !== undefined) hlavicky['Content-Type'] = formular ? 'application/x-www-form-urlencoded' : 'application/fhir+json';
    const r = await this.fetchFn(url.href, {
      method: metoda, redirect: 'error', headers: hlavicky, body: formular ? telo.toString() : JSON.stringify(telo),
      signal: d.signal,
    });
    d.signal.throwIfAborted();
    if (!r.ok) throw new FhirChyba('Server FHIR odmítl požadavek (HTTP ' + r.status + ').', r.status);
    over(!r.redirected && (cteni ? r.status === 200 : [200, 201, 204].includes(r.status)));
    if (formular) over(/^application\/(?:fhir\+)?json(?:\s*;|$)/i.test(r.headers.get('content-type') ?? ''));
    const data = await obsah(r, d);
    if (!cteni && (data === undefined || (objekt(data) && data.id === undefined))) {
      const lokace = r.headers.get('location') ?? r.headers.get('content-location') ?? '';
      const id = /\/([^/]+)\/_history\//.exec(lokace)?.[1] ?? lokace.split('/').filter(Boolean).at(-1);
      if (idFhir(id)) return { ...(objekt(data) ? data : {}), id };
    }
    return data;
  }

  metadata(): Promise<Zdroj> {
    return this.dotaz(async (d) => {
      const z = await this.pozadavek(d, new URL('metadata', d.zaklad));
      over(jeZdroj(z) && z.resourceType === 'CapabilityStatement' && (z.fhirVersion === '4.0.1' || z.fhirVersion === '4.0.0'));
      return z;
    });
  }

  cist(typ: string, id: string): Promise<Zdroj> {
    return this.dotaz(async (d) => {
      over(typZdroje(typ) && idFhir(id));
      const z = await this.pozadavek(d, new URL(typ + '/' + id, d.zaklad));
      over(jeZdroj(z) && z.resourceType === typ && z.id === id);
      if (!d.demo && ukazka(z)) throw new FhirChyba('Záznam FHIR nebyl nalezen.', 404);
      return z;
    });
  }

  vytvorit(zdroj: Zdroj): Promise<Zdroj> {
    const { id: _id, ...bezId } = zdroj;
    return this.dotaz(async (d) => {
      over(typZdroje(zdroj.resourceType));
      const z = await this.pozadavek(d, new URL(zdroj.resourceType, d.zaklad), 'POST', bezId);
      over(objekt(z) && idFhir(z.id) && (z.resourceType === undefined || z.resourceType === zdroj.resourceType));
      return { resourceType: zdroj.resourceType, ...z };
    });
  }

  aktualizovat(zdroj: Zdroj & { id: string }): Promise<Zdroj> {
    return this.dotaz(async (d) => {
      over(typZdroje(zdroj.resourceType) && idFhir(zdroj.id));
      const z = await this.pozadavek(d, new URL(zdroj.resourceType + '/' + zdroj.id, d.zaklad), 'PUT', zdroj);
      if (z === undefined) return { resourceType: zdroj.resourceType, id: zdroj.id };
      over(objekt(z) && z.id === zdroj.id && (z.resourceType === undefined || z.resourceType === zdroj.resourceType));
      return { resourceType: zdroj.resourceType, ...z };
    });
  }

  async hledat(typ: string, parametry: Record<string, string>): Promise<Zdroj[]> {
    return (await this.vyhledat(typ, parametry, 'strana')).zaznamy;
  }

  async hledatVse(typ: string, parametry: Record<string, string>): Promise<Zdroj[]> {
    return (await this.vyhledat(typ, parametry, 'vse')).zaznamy;
  }

  /** Jedna stránka přes FHIR POST _search. Žádné parametry v URL ani následování odkazů serveru. */
  hledatSoukrome(typ: string, parametry: Record<string, string>): Promise<Strana> {
    return this.vyhledat(typ, parametry, 'soukrome');
  }

  private vyhledat(typ: string, parametry: Record<string, string>, rezim: 'strana' | 'vse' | 'soukrome'): Promise<Strana> {
    return this.dotaz(async (d) => {
      over(typZdroje(typ));
      const soukrome = rezim === 'soukrome';
      const vse = rezim === 'vse';
      const prvni = new URL(soukrome ? typ + '/_search' : typ, d.zaklad);
      const q = new URLSearchParams(parametry);
      if (vse) q.set('_total', 'accurate');
      // I zúžená odpověď musí umožnit kontrolu značek ukázkových dat.
      if (q.has('_elements')) q.set('_elements', [...new Set([...q.get('_elements')!.split(','), 'id', 'meta'])].join(','));
      if (!soukrome) prvni.search = q.toString();
      const navstivene = new Set<string>();
      const shody = new Set<string>();
      const prilohy = new Map<string, { zdroj: Zdroj; strana: number }>();
      const vysledek: Zdroj[] = [];
      let pocet = 0;
      let celkem: number | undefined;
      let url: URL | undefined = prvni;
      while (url) {
        over(!navstivene.has(url.href), NEUPLNE);
        over(navstivene.size < MAX_STRAN, PRILIS);
        navstivene.add(url.href);
        const b: unknown = soukrome ? await this.pozadavek(d, url, 'POST', q) : await this.pozadavek(d, url);
        over(objekt(b) && b.resourceType === 'Bundle' && b.type === 'searchset');
        if (b.total !== undefined) {
          over(typeof b.total === 'number' && Number.isSafeInteger(b.total) && b.total >= 0);
          over(!vse || b.total <= MAX_ZAZNAMU, PRILIS);
          over(celkem === undefined || celkem === b.total, NEUPLNE);
          celkem = b.total;
        }
        over(b.entry === undefined || Array.isArray(b.entry));
        for (const e of b.entry ?? []) {
          over(++pocet <= MAX_ZAZNAMU, PRILIS);
          over(objekt(e) && jeZdroj(e.resource) && (e.search === undefined || objekt(e.search)));
          const z = e.resource;
          const rezim = e.search?.mode;
          if (z.resourceType === 'OperationOutcome') {
            over(rezim === 'outcome' && Array.isArray(z.issue) && z.issue.length > 0
              && z.issue.every((i) => objekt(i) && i.severity === 'information' && i.code !== 'incomplete'), NEUPLNE);
            continue;
          }
          over(idFhir(z.id));
          const klic = z.resourceType + '/' + z.id;
          if (soukrome) over(!shody.has(klic) && !prilohy.has(klic), NEUPLNE);
          if (rezim === 'include' || (rezim === undefined && z.resourceType !== typ)) {
            over(q.has('_include') || q.has('_revinclude'));
            if (q.get('_include') === 'Observation:encounter') over(z.resourceType === 'Encounter');
            // FHIR R4 může přiložit stejnou návštěvu ke každé stránce jejích měření.
            const predchozi = prilohy.get(klic);
            if (predchozi) {
              over(predchozi.strana !== navstivene.size && isDeepStrictEqual(z, predchozi.zdroj), NEUPLNE);
              predchozi.strana = navstivene.size;
              continue;
            }
            prilohy.set(klic, { zdroj: z, strana: navstivene.size });
          } else {
            over(z.resourceType === typ && (rezim === 'match' || rezim === undefined));
            over(!shody.has(klic), NEUPLNE);
            shody.add(klic);
          }
          if (d.demo || !ukazka(z)) vysledek.push(z);
        }
        // Bundle.total zahrnuje i ukázky, ale pouze mezi vlastními výsledky dotazu.
        over(celkem === undefined || shody.size <= celkem, NEUPLNE);
        if (soukrome) {
          const dalsi = odkazDalsi(b.link) !== undefined || (celkem !== undefined && celkem > shody.size);
          return { zaznamy: vysledek, dalsi };
        }
        url = vse ? dalsiStrana(b.link, url) : undefined;
      }
      over(!vse || celkem === undefined || shody.size === celkem, NEUPLNE);
      return { zaznamy: vysledek, dalsi: false };
    });
  }

  transakce(bundle: Bundle & { type: 'transaction' | 'batch' }): Promise<Bundle> {
    return this.dotaz(async (d) => {
      const b = await this.pozadavek(d, d.zaklad, 'POST', bundle);
      over(objekt(b) && b.resourceType === 'Bundle' && b.type === bundle.type + '-response');
      return b as unknown as Bundle;
    });
  }
}

/** „Patient/123/_history/1“ → „123“ */
export const idZLokace = (lokace: string | undefined): string | undefined =>
  lokace ? (/^[A-Za-z]+\/([^/]+)/.exec(lokace)?.[1]) : undefined;
