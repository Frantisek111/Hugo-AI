import { afterEach, describe, expect, it, vi } from 'vitest';
import { HUGO_CS } from '../../shared/iris.js';
import type { IrisConfig } from './config.js';
import { FhirChyba, FhirKlient, type Zdroj } from './fhir.js';
import { ucinekZFhir } from './ucinek.js';

const cfg: IrisConfig = {
  zapnuto: true, fhirUrl: 'https://iris.invalid/fhir/r4', user: 'test', pass: 'test',
  sqlHost: '', sqlPort: 1972, namespace: 'TEST',
};
const schopnosti = { resourceType: 'CapabilityStatement', fhirVersion: '4.0.1' };
const pacient = { resourceType: 'Patient', id: 'P1' };
const demo = { tag: [{ system: 'urn:test', code: 'jine' }, { system: HUGO_CS, code: 'demo' }] };
const zaznam = (resource: Zdroj, mode = 'match') => ({ resource, search: { mode } });
const strana = (entry: unknown[], total?: number, url?: string) => ({
  resourceType: 'Bundle', type: 'searchset', total, entry,
  link: url ? [{ relation: 'next', url }] : undefined,
});
const json = (x: unknown) => new Response(JSON.stringify(x), { headers: { 'Content-Type': 'application/fhir+json' } });

/** Všechny odpovědi včetně dalších stran dodá náhrada fetch. */
function sestava(odpovedi: unknown[], ukazky = false) {
  const volani: { url: URL; init?: RequestInit }[] = [];
  const klient = new FhirKlient(() => ({ ...cfg, demo: ukazky }), async (url, init) => {
    const odpoved = odpovedi[volani.length];
    volani.push({ url: new URL(String(url)), init });
    if (odpoved instanceof Error) throw odpoved;
    return odpoved instanceof Response ? odpoved : json(odpoved);
  });
  return { klient, volani };
}

afterEach(() => { vi.useRealTimers(); });

describe('Úplný přehled z FHIR', () => {
  const subject = { reference: 'Patient/P1' };
  const kod = (code: string) => ({ coding: [{ system: HUGO_CS, code }] });
  const navsteva = { resourceType: 'Encounter', id: 'E1', subject, status: 'finished', type: [kod('ekg')] };
  const pred = {
    resourceType: 'Observation', id: 'O1', status: 'final', subject, encounter: { reference: 'Encounter/E1' },
    code: kod('fear-before'), valueInteger: 5,
  };
  const po = { ...pred, id: 'O2', code: kod('fear-after'), valueInteger: 0 };
  const parametry = { _include: 'Observation:encounter', _count: '1' };

  it('spojí dvojici přes dvě stránky a opakovaně přiloženou návštěvu zachová jen jednou', async () => {
    const dalsi = cfg.fhirUrl + '/Observation?cursor=B%2BC%3D';
    const { klient, volani } = sestava([
      strana([zaznam(pred), zaznam(navsteva, 'include')], 2, dalsi),
      strana([{ resource: po }, { resource: navsteva }], 2),
    ]);
    const zdroje = await klient.hledatVse('Observation', parametry);
    expect(zdroje).toEqual([pred, navsteva, po]);
    expect(ucinekZFhir(zdroje, 0).podle_vysetreni).toEqual([
      { vysetreni: 'ekg', pocet: 1, prumer_pred: 5, prumer_po: 0 },
    ]);
    expect(volani).toHaveLength(2);
    expect(volani[0].url.searchParams.get('_total')).toBe('accurate');
    expect(volani[1].url.href).toBe(dalsi);
    for (const { init } of volani) expect(init?.redirect).toBe('error');
  });

  it('běžné hledání skončí na první straně, úplné následuje relativní odkaz i bez total', async () => {
    const a = strana([zaznam(pred)], undefined, '?dalsi=2');
    const b = strana([zaznam(po)]);
    const { klient, volani } = sestava([a, a, b]);
    await expect(klient.hledat('Observation', parametry)).resolves.toEqual([pred]);
    expect(volani).toHaveLength(1);
    await expect(klient.hledatVse('Observation', parametry)).resolves.toEqual([pred, po]);
    expect(volani[2].url.href).toBe(cfg.fhirUrl + '/Observation?dalsi=2');
  });

  it('nevrátí část přehledu při chybějících, duplicitních nebo rozporných výsledcích', async () => {
    const prvni = strana([zaznam(pred), zaznam(navsteva, 'include')], 2, '?strana=2');
    const jina = { ...navsteva, status: 'in-progress' };
    for (const druha of [
      strana([], 2), strana([zaznam(pred)], 2), strana([zaznam(po)], 3),
      strana([zaznam(po), zaznam(jina, 'include')], 2),
      strana([zaznam(po), zaznam(navsteva, 'include'), zaznam(navsteva, 'include')], 2),
      strana([zaznam(po), zaznam({ resourceType: 'OperationOutcome', issue: [{ severity: 'warning', code: 'incomplete' }] }, 'outcome')], 2),
      new Response('soukromé', { status: 503 }), new Response('neúplné', { status: 206 }),
    ]) await expect(sestava([prvni, druha]).klient.hledatVse('Observation', parametry)).rejects.toBeInstanceOf(FhirChyba);
  });

  it('neodešle další požadavek mimo adresu dotazu, na přesměrování ani při dvou pokračováních', async () => {
    const zaklad = cfg.fhirUrl;
    for (const url of [
      'https://cizi.invalid/fhir/r4/Observation?p=2', '/jinde/Observation?p=2', zaklad + '/Patient?p=2',
      'http://iris.invalid/fhir/r4/Observation?p=2', 'https://iris.invalid:8443/fhir/r4/Observation?p=2',
      '//cizi.invalid/fhir/r4/Observation?p=2', '../r4/Observation?p=2', 'Observation?p=2#cast',
      'https://uzivatel@iris.invalid/fhir/r4/Observation?p=2', 'https://[', 'Observation',
    ]) {
      const { klient, volani } = sestava([strana([], 1, url)]);
      await expect(klient.hledatVse('Observation', parametry)).rejects.toBeInstanceOf(FhirChyba);
      expect(volani).toHaveLength(1);
    }
    const link = [{ relation: 'next', url: '?p=2' }, { relation: 'next', url: '?p=3' }];
    for (const r of [{ ...strana([], 0), link }, Response.redirect('https://cizi.invalid/', 302)]) {
      const { klient, volani } = sestava([r]);
      await expect(klient.hledatVse('Observation', parametry)).rejects.toBeInstanceOf(FhirChyba);
      expect(volani).toHaveLength(1);
    }
  });

  it('zastaví cyklus, nadměrný počet stran, výsledků i příliš dlouhé tělo bez hlavičky', async () => {
    const opakovani = strana([], 1, '?p=2');
    const cyklus = sestava([opakovani, opakovani]);
    await expect(cyklus.klient.hledatVse('Observation', {})).rejects.toThrow('úplné');
    expect(cyklus.volani).toHaveLength(2);
    const dlouhy = sestava(Array.from({ length: 21 }, (_, i) => strana([], undefined, '?p=' + (i + 2))));
    await expect(dlouhy.klient.hledatVse('Observation', {})).rejects.toThrow('příliš velký');
    expect(dlouhy.volani).toHaveLength(20);
    const telo = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(new Uint8Array(8 * 1024 * 1024 + 1)); } });
    for (const r of [strana([], 10_001), new Response(telo), new Response('{}', { headers: { 'Content-Length': '99000000' } })]) {
      await expect(sestava([r]).klient.hledatVse('Observation', {})).rejects.toThrow('příliš velký');
    }
  });
});

describe('Čtení a ověření serveru', () => {
  it('pouze v ukázkovém režimu vrátí označený záznam i z další strany a příloh', async () => {
    const ukazka = { ...pacient, id: 'P2', meta: demo };
    const prilozena = { resourceType: 'Encounter', id: 'E1', meta: demo };
    const prvni = strana([zaznam(pacient), zaznam(prilozena, 'include')], 2, '?pokrocit=1');
    const druha = strana([zaznam(ukazka)], 2);
    const parametry = { _revinclude: 'Encounter:patient', _elements: 'name' };
    for (const povoleno of [false, true]) {
      const { klient, volani } = sestava([ukazka, druha, prvni, druha], povoleno);
      const nacteni = klient.cist('Patient', 'P2');
      if (povoleno) await expect(nacteni).resolves.toEqual(ukazka);
      else await expect(nacteni).rejects.toMatchObject({ status: 404 });
      await expect(klient.hledat('Patient', parametry)).resolves.toEqual(povoleno ? [ukazka] : []);
      await expect(klient.hledatVse('Patient', parametry)).resolves.toEqual(povoleno ? [pacient, prilozena, ukazka] : [pacient]);
      expect(volani[1].url.searchParams.get('_elements')).toBe('name,id,meta');
      expect(parametry._elements).toBe('name');
    }
  });

  it('nerozpozná prázdné tělo, HTML, jiný typ ani neplatnou verzi jako funkční FHIR R4', async () => {
    for (const r of [
      new Response(null), new Response('<html>soukromé</html>'), new Response(null, { status: 204 }),
      null, [], {}, pacient, { resourceType: 'CapabilityStatement' }, { ...schopnosti, fhirVersion: '5.0.0' },
      { resourceType: 'OperationOutcome', issue: [{ diagnostics: 'soukromé' }] },
    ]) await expect(sestava([r]).klient.metadata()).rejects.toMatchObject({
      status: 502, message: 'Server FHIR vrátil neplatnou odpověď.',
    });
    await expect(sestava([schopnosti]).klient.metadata()).resolves.toEqual(schopnosti);
  });

  it('odmítne záměnu záznamu, chybnou odpověď vyhledávání a neplatné části adresy', async () => {
    for (const r of [{ ...pacient, id: 'P2' }, { ...pacient, resourceType: 'Device' }, { ...pacient, meta: { tag: 'demo' } }]) {
      await expect(sestava([r]).klient.cist('Patient', 'P1')).rejects.toBeInstanceOf(FhirChyba);
    }
    for (const r of [pacient, { resourceType: 'Bundle', type: 'history' }, strana([{}]), strana([zaznam(pacient)], -1),
      { ...strana([]), entry: {} }, strana([zaznam({ ...pacient, id: 'a/b' })])]) {
      await expect(sestava([r]).klient.hledat('Patient', {})).rejects.toBeInstanceOf(FhirChyba);
    }
    const { klient, volani } = sestava([]);
    await expect(klient.cist('Patient', '..')).rejects.toBeInstanceOf(FhirChyba);
    await expect(klient.hledatVse('../jinam', {})).rejects.toBeInstanceOf(FhirChyba);
    expect(volani).toHaveLength(0);
  });

  it('nezveřejní obsah chyby serveru, přenosu ani čtení těla', async () => {
    const telo = new ReadableStream({ start(c) { c.error(new Error('soukromé')); } });
    for (const r of [new Error('soukromé'), new Response(telo), new Response('soukromé', { status: 403 })]) {
      await expect(sestava([r]).klient.metadata()).rejects.toMatchObject({ message: expect.not.stringContaining('soukromé') });
    }
  });

  it('časový limit zahrnuje i čekání na nedokončené tělo a ukončí čtení', async () => {
    vi.useFakeTimers();
    const zrusit = vi.fn();
    const telo = new ReadableStream<Uint8Array>({ cancel: zrusit });
    const { klient, volani } = sestava([new Response(telo)]);
    const overeno = expect(klient.metadata()).rejects.toMatchObject({ status: 0, message: 'FHIR server neodpověděl včas.' });
    await vi.advanceTimersByTimeAsync(10_001);
    await overeno;
    expect(volani[0].init?.signal?.aborted).toBe(true);
    expect(zrusit).toHaveBeenCalledOnce();
  });

  it('každá další stránka čerpá ze stejného časového limitu', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 6000));
      return json(strana([zaznam(pacient)], 2, '?dalsi=2'));
    });
    const klient = new FhirKlient(() => cfg, fetchFn);
    const vysledek = expect(klient.hledatVse('Patient', {})).rejects.toMatchObject({
      status: 0, message: 'FHIR server neodpověděl včas.',
    });
    await vi.advanceTimersByTimeAsync(10_001);
    await vysledek;
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });

  it('zachová vytvoření pomocí Location a aktualizaci bez těla', async () => {
    const { klient } = sestava([
      new Response(null, { status: 201, headers: { Location: cfg.fhirUrl + '/Patient/P1/_history/1' } }),
      new Response(null, { status: 204 }),
    ]);
    await expect(klient.vytvorit(pacient)).resolves.toEqual(pacient);
    await expect(klient.aktualizovat(pacient)).resolves.toEqual(pacient);
    await expect(sestava([null]).klient.aktualizovat(pacient)).rejects.toBeInstanceOf(FhirChyba);
  });
});
