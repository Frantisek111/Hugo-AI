import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Navsteva } from '../../shared/vysetreni.js';
import { HUGO_CS, PROFIL_MAX } from '../../shared/iris.js';
import type { IrisConfig } from './config.js';
import { FhirKlient, type Zdroj } from './fhir.js';
import { profilSablonou, vekZ, zkratit, type Podklady } from './profil.js';
import { FhirSync } from './sync.js';
import { coPomohlo } from './vektory.js';

const CFG: IrisConfig = { zapnuto: true, fhirUrl: 'http://iris.test/fhir/r4', user: 'u', pass: 'p', sqlHost: '', sqlPort: 1972, namespace: 'USER' };

/** malý FHIR server v paměti: POST vytvoří id, PUT nahradí, GET Typ/id; dostupnost se dá vypnout */
function falesnyFhir() {
  const db = new Map<string, Zdroj>();
  const log: string[] = [];
  let dalsi = 1;
  const stav = { dostupny: true };
  const fetchFn = (async (url: string | URL, init?: RequestInit) => {
    if (!stav.dostupny) throw new TypeError('fetch failed');
    const u = new URL(String(url));
    const cesta = u.pathname.replace('/fhir/r4/', '');
    const metoda = init?.method ?? 'GET';
    log.push(`${metoda} ${cesta}`);
    const json = (status: number, data: unknown, hlavicky: Record<string, string> = {}) =>
      new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/fhir+json', ...hlavicky } });
    const [typ, id] = cesta.split('/');
    if (metoda === 'POST') {
      const z = { ...(JSON.parse(String(init!.body)) as Zdroj), id: String(dalsi++) };
      db.set(`${typ}/${z.id}`, z);
      return json(201, z, { location: `${typ}/${z.id}/_history/1` });
    }
    if (metoda === 'PUT') {
      const z = JSON.parse(String(init!.body)) as Zdroj;
      db.set(`${typ}/${id}`, z);
      return json(200, z);
    }
    if (typ === 'metadata') return json(200, { resourceType: 'CapabilityStatement', fhirVersion: '4.0.1' });
    const z = db.get(`${typ}/${id}`);
    return z ? json(200, z) : json(404, { resourceType: 'OperationOutcome', issue: [{ diagnostics: 'nenalezeno' }] });
  }) as unknown as typeof fetch;
  return { db, log, stav, klient: new FhirKlient(() => CFG, fetchFn) };
}

const navsteva = (z: Partial<Navsteva> = {}): Navsteva => ({
  id: 'n1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni: 'Odběry', umisteni: 'pokoj 12', vysetreni: 'odber', jazyk: 'cs',
  dite_jmeno: 'Ema', dite_vek: '6', zacatek: new Date().toISOString(), konec: null, faze_aktualni: null, casova_osa: [],
  strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false, fhir_patient: 'P1', ...z,
});

const uklid: (() => void)[] = [];
afterEach(() => {
  for (const f of uklid.splice(0).reverse()) f();
  vi.restoreAllMocks();
});

function sestava(nav: Navsteva[], upo: Upozorneni[] = []) {
  const f = falesnyFhir();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-fhir-'));
  const data = { nav, upo };
  const sync = new FhirSync({
    klient: f.klient, zapnuto: () => true, dataDir: dir, zacatekUkazky: 0,
    navstevy: () => data.nav, upozorneni: () => data.upo, zarizeni: () => ({ nazev: 'Medvídek Bruno' }) as never,
  });
  uklid.push(() => { sync.zastavit(); fs.rmSync(dir, { recursive: true, force: true }); });
  return { ...f, sync, data, dir };
}

const zdroje = (db: Map<string, Zdroj>, typ: string) => [...db.values()].filter((z) => z.resourceType === typ);

describe('Místní ukázka zápisu do FHIR', () => {
  it('začne novými záznamy, včerejší ani právě běžící návštěvu nezařadí', async () => {
    const f = falesnyFhir();
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ukazka-'));
    const od = Date.parse('2026-03-26T14:00:00Z');
    const nav = [-3600_000, -1, 0].map((posun) => navsteva({ id: String(posun), zacatek: new Date(od + posun).toISOString() }));
    const sync = new FhirSync({
      klient: f.klient, zapnuto: () => true, dataDir, now: () => od,
      navstevy: () => nav, upozorneni: () => [], zarizeni: () => undefined,
    });
    uklid.push(() => { sync.zastavit(); fs.rmSync(dataDir, { recursive: true, force: true }); });
    expect(sync.stavNavstevy('-1', nav[1].zacatek)).toBe('vypnuto');
    await sync.zpracovat();
    expect(zdroje(f.db, 'Encounter')).toMatchObject([{ identifier: [{ value: '0' }] }]);
    expect(sync.stavNavstevy('0', nav[2].zacatek)).toBe('synchronizovano');
  });

  it.each(['', 'neznáme', '__proto__'])('bez ověřeného výkonu „%s“ neposílá odběr ani měření', async (vysetreni) => {
    const t = sestava([navsteva({
      vysetreni, strach: { pred: 5, po: 0, behem: [] }, souhrn: { text: 'Pouze místní', cas: new Date().toISOString() },
    })]);
    t.sync.soulad();
    await t.sync.zpracovat();
    const [enc] = zdroje(t.db, 'Encounter');
    expect(enc).toMatchObject({ status: 'in-progress', subject: { reference: 'Patient/P1' } });
    expect(enc).not.toHaveProperty('type');
    expect(zdroje(t.db, 'Observation')).toHaveLength(0);
    expect(zdroje(t.db, 'DocumentReference')).toHaveLength(0);
  });

  it('do FHIR neodešle chybné hodnocení ani po načtení starého záznamu', async () => {
    const t = sestava([navsteva({ strach: { pred: 3.5, po: 6, behem: [] } })]);
    await t.sync.zpracovat();
    expect(zdroje(t.db, 'Observation')).toHaveLength(0);
  });

  it('neodesílá čekárnu ani dříve zařazený záznam po anonymizaci', async () => {
    const t = sestava([navsteva({ zarizeni: '' })]);
    t.sync.soulad();
    expect(t.sync.fronty().cekajici).toBe(0);
    t.data.nav = [navsteva()];
    t.sync.soulad();
    expect(t.sync.fronty().cekajici).toBeGreaterThan(0);
    t.data.nav = [navsteva({ anonymizovano: true })];
    await t.sync.zpracovat();
    expect(t.sync.fronty().cekajici).toBe(0);
    expect(t.log).toEqual([]);
  });

  it('nepřipojí starou frontu k jinému oddělení a při poškození souboru nezačne od nuly', () => {
    const t = sestava([navsteva()]);
    t.sync.soulad();
    const spustit = () => new FhirSync({
      klient: t.klient, zapnuto: () => true, dataDir: t.dir, cil: ['Jiné oddělení', 'https://jiny.example'],
      navstevy: () => [], upozorneni: () => [], zarizeni: () => undefined,
    });
    expect(spustit).toThrow('připojení');
    fs.writeFileSync(path.join(t.dir, 'fhir-mapa.json'), '{"chybí":');
    expect(spustit).toThrow('zálohy');
  });

  it('při vrácení během odesílání doručí i novější stav, bez druhého vytvoření návštěvy', async () => {
    const t = sestava([navsteva()]);
    const vytvorit = t.klient.vytvorit.bind(t.klient);
    vi.spyOn(t.klient, 'vytvorit').mockImplementation(async (zdroj) => {
      if (zdroj.resourceType === 'Encounter') {
        t.data.nav = [navsteva({ konec: new Date().toISOString() })];
        t.sync.soulad();
      }
      return vytvorit(zdroj);
    });
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(t.sync.fronty().cekajici).toBe(1);
    expect(zdroje(t.db, 'Encounter')[0].status).toBe('in-progress');
    await t.sync.zpracovat();
    expect(t.sync.fronty().cekajici).toBe(0);
    expect(zdroje(t.db, 'Encounter')).toMatchObject([{ status: 'finished' }]);
  });

  it('nedovolí přesměrování a nezobrazuje diagnostický text nemocničního serveru', async () => {
    const klient = new FhirKlient(() => CFG, async (_url, init) => {
      expect(init?.redirect).toBe('error');
      return new Response(JSON.stringify({ issue: [{ diagnostics: 'Soukromá diagnóza' }] }), { status: 422 });
    });
    await expect(klient.metadata()).rejects.toMatchObject({ status: 422, message: 'Server FHIR odmítl požadavek (HTTP 422).' });
  });

  it('vydání → Device + Encounter s pacientem; strach a souhrn odkazují na Encounter; vrácení = PUT finished, bez duplikátů', async () => {
    const t = sestava([navsteva()]);
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(zdroje(t.db, 'Device')).toHaveLength(1);
    const [enc] = zdroje(t.db, 'Encounter');
    expect(enc).toMatchObject({ status: 'in-progress', subject: { reference: 'Patient/P1' } });

    t.data.nav = [navsteva({ strach: { pred: 4, po: 1, behem: [] }, souhrn: { text: '1. Dítě: Ema\n2. Strach a co pomohlo: pohádka o hasičích pomohla\n3. Pozor', cas: new Date().toISOString() } })];
    t.sync.soulad();
    await t.sync.zpracovat();
    const obs = zdroje(t.db, 'Observation');
    expect(obs.map((o) => (o.code as { coding: { code: string }[] }).coding[0].code).sort()).toEqual(['fear-after', 'fear-before']);
    expect(obs.every((o) => (o.encounter as { reference: string }).reference === `Encounter/${enc.id}`)).toBe(true);
    expect(obs.find((o) => o.valueInteger === 4)).toBeTruthy();
    const [doc] = zdroje(t.db, 'DocumentReference');
    expect(Buffer.from((doc.content as { attachment: { data: string } }[])[0].attachment.data, 'base64').toString()).toContain('hasičích');

    t.data.nav = [navsteva({ konec: new Date().toISOString(), strach: { pred: 4, po: 1, behem: [] }, souhrn: { text: 'nový souhrn', cas: new Date().toISOString(), aktualizovano: true } })];
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(zdroje(t.db, 'Encounter')).toHaveLength(1);
    expect(zdroje(t.db, 'Encounter')[0].status).toBe('finished');
    expect(zdroje(t.db, 'DocumentReference')).toHaveLength(1);
    expect(t.log.filter((l) => l.startsWith('PUT'))).toEqual(expect.arrayContaining([`PUT Encounter/${enc.id}`, `PUT DocumentReference/${doc.id}`]));
    // nic se nemění → nic se neposílá
    const pred = t.log.length;
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(t.log.length).toBe(pred);
    expect(t.sync.stavNavstevy('n1')).toBe('synchronizovano');
  });

  it('server nedostupný: nic se neztratí, po návratu se fronta odešle; fronta přežije restart', async () => {
    const t = sestava([navsteva({ strach: { pred: 3, po: null, behem: [] } })]);
    t.stav.dostupny = false;
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(t.sync.fronty().cekajici).toBeGreaterThan(0);
    expect(t.sync.stavNavstevy('n1')).toBe('ceka');
    expect(t.sync.operace()[0]).toMatchObject({ stav: expect.stringMatching(/chyba|ceka/) });

    // restart: nová instance ze stejných souborů
    const po = new FhirSync({
      klient: t.klient, zapnuto: () => true, dataDir: t.dir,
      navstevy: () => t.data.nav, upozorneni: () => [], zarizeni: () => undefined,
    });
    uklid.push(() => po.zastavit());
    expect(po.fronty().cekajici).toBe(t.sync.fronty().cekajici);
    t.stav.dostupny = true;
    for (const op of po.operace()) po.znovu(op.id);
    for (let i = 0; i < 4; i++) await po.zpracovat();
    expect(po.fronty().cekajici).toBe(0);
    expect(zdroje(t.db, 'Observation')).toHaveLength(1);
  });

  it('prosba → Communication (vzkaz + citace); přivolání → Flag, po Jdu tam inactive; přepis rozhovoru se neposílá', async () => {
    const cas = new Date(Date.now() + 1000).toISOString(); // během návštěvy
    const u = (z: Partial<Upozorneni>): Upozorneni => ({
      id: 'u1', zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', umisteni: '', cas, uroven: 'dulezite', popis: 'p', citace: 'je mi zima',
      zdroj: 'medvidek', stav: 'nove', volat: true, eskalovano: false, ponechat: false, ...z,
    });
    const t = sestava([navsteva()], [u({ prosba: true, vzkaz: 'Je mu zima, chce deku' }), u({ id: 'u2', citace: 'bolí to' })]);
    t.sync.soulad();
    for (let i = 0; i < 3; i++) await t.sync.zpracovat();
    const [kom] = zdroje(t.db, 'Communication');
    expect(kom).toMatchObject({ payload: [{ contentString: 'Je mu zima, chce deku' }], note: [{ text: 'je mi zima' }] });
    expect(zdroje(t.db, 'Flag')[0].status).toBe('active');
    t.data.upo = [t.data.upo[0], u({ id: 'u2', stav: 'jde', jde_cas: cas })];
    t.sync.soulad();
    await t.sync.zpracovat();
    expect(zdroje(t.db, 'Flag')).toHaveLength(1);
    expect(zdroje(t.db, 'Flag')[0].status).toBe('inactive');
    expect(JSON.stringify([...t.db.values()])).not.toMatch(/replika|prepis/);
  });
});

describe('FÁZE 7: Profil pro HUGO', () => {
  const podklady: Podklady = {
    pacient: { id: 'P1', jmeno: 'Tomáš', vek: 6, narozeni: null, jazyk: 'cs', vracejici: true },
    vysetreni: 'odber', doprovod: 'maminka',
    poznamky: ['Stydlivý, nenaléhat. Miluje dinosaury. Nemluvit o krvi, říkat „malé píchnutí“.'],
    navstevy: [{ encounter: 'E1', datum: '2026-10-14T10:00:00Z', vysetreni: 'odber', strach_pred: 5, strach_po: 2, souhrn: '1. Dítě\n2. Strach a co pomohlo: pohádka o hasičích a počítání do deseti\n3. Pozor' }],
    historie: [], podobne: [{ text: '5 let, odběr: pomohlo foukání do dlaně.', patient: 'anon-1', druh: 'co_pomohlo', vysetreni: 'odber', skore: 0.8 }],
    zdroje: [],
  };

  it('šablona: jméno, věk, jazyk, dnešní vyšetření, strach minule, co pomohlo, poznámky, doprovod; do limitu', () => {
    const t = profilSablonou(podklady);
    expect(t).toContain('Jmenuje se Tomáš, 6 let, mluví česky.');
    expect(t).toContain('Dnes odběr krve, je s ním maminka.');
    expect(t).toMatch(/5\/5, po vyšetření 2\/5/);
    expect(t).toContain('hasičích');
    expect(t).toContain('maminka');
    expect(t.length).toBeLessThanOrEqual(PROFIL_MAX);
  });

  it('zkrácení na celé věty, věk z data narození, co pomohlo ze souhrnu', () => {
    expect(zkratit('Věta jedna. '.repeat(200), 100).endsWith('.')).toBe(true);
    expect(zkratit('Věta jedna. '.repeat(200), 100).length).toBeLessThanOrEqual(100);
    expect(vekZ('2020-01-01', new Date('2026-11-28'))).toBe(6);
    expect(coPomohlo('1. Dítě: Ema\n2. Strach a co pomohlo: před 4, po 1; pomohlo dýchání\n3. Pozor')).toEqual(['před 4, po 1; pomohlo dýchání']);
    expect(HUGO_CS).toMatch(/^https:/);
  });
});
