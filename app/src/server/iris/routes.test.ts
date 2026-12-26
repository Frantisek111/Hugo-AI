import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HUGO_CS } from '../../shared/iris.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { testovaciFaze2 } from '../events/testovaci-jadro.js';
import { pouzitUcty } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import * as config from './config.js';
import { vytvoritIris } from './index.js';
import { IrisSql } from './sidecar.js';

const uklid: (() => Promise<void>)[] = [];
afterEach(async () => {
  for (const ukoncit of uklid.splice(0)) await ukoncit();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  pouzitUcty(undefined);
});

const oddeleni = 'Odběry';
const kod = (code: string) => ({ coding: [{ system: HUGO_CS, code }] });
const strana = (zdroje: unknown[], navic: object = {}) => Response.json({
  resourceType: 'Bundle', type: 'searchset', entry: zdroje.map((resource) => ({ resource })), ...navic,
});

async function priprava(zapnuto = true, demo = false) {
  const app = Fastify();
  const t = testovaciFaze2();
  const ucty = testovaciUcty();
  const sestra = ucty.hlavicky('sestra', [oddeleni]);
  const jina = ucty.hlavicky('sestra', ['EKG']);
  const sit = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', sit);
  vi.spyOn(config, 'nactiIrisConfig').mockReturnValue({
    zapnuto, oddeleni, fhirUrl: 'https://iris.invalid/fhir', user: 'test', pass: 'test',
    sqlHost: '', sqlPort: 1972, namespace: 'TEST', demo,
  });
  const hlaseni: Upozorneni[] = [];
  const priZmene = vi.fn();
  const iris = vytvoritIris({
    dataDir: t.dir, kniha: t.f2.navstevy, upozorneni: () => hlaseni,
    zarizeni: t.jadro.getDevice, onChange: priZmene,
  });
  uklid.push(async () => {
    iris.zastavit();
    await app.close();
    for (const slozka of [dirname(ucty.soubor), t.dir]) rmSync(slozka, { recursive: true, force: true });
  });
  await app.register(iris.routes);
  const cist = (url: string, headers = sestra) => app.inject({ method: 'GET', url, headers });
  return { app, t, iris, sit, ucty, sestra, jina, cist, hlaseni, priZmene };
}

describe('Oddělení vyhledávání a zápisů', () => {
  const metadata = () => Response.json({ resourceType: 'CapabilityStatement', fhirVersion: '4.0.1' });

  it.each([true, false])('mimo ukázku nevytvoří frontu, SQL ani odběr změn při zapnutí %s', async (zapnuto) => {
    const sql = vi.spyOn(IrisSql.prototype, 'sql').mockRejectedValue(new Error('SQL se nesmí spustit'));
    const { app, t, iris, sit, cist, ucty, priZmene } = await priprava(zapnuto);
    const headers = ucty.hlavicky();
    expect((await cist('/api/iris/stav')).statusCode).toBe(403);
    expect((await cist('/api/iris/stav', headers)).json()).toMatchObject({
      zapnuto, demo: false, rezim: zapnuto ? 'cteni' : 'vypnuto', oddeleni, operace: [], fronta: { cekajici: 0, chybne: 0 },
    });
    const nova = t.f2.navstevy.vydat({
      zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni, umisteni: '', vysetreni: 'odber',
      jazyk: 'cs', dite_jmeno: 'Ema', dite_vek: '6', fhir_patient: 'P1',
    });
    expect(nova.fhir_stav).toBeUndefined();
    expect(iris.sync).toBeUndefined();
    expect(priZmene).not.toHaveBeenCalled();
    const volat = (url: string) => app.inject({ method: 'POST', url, headers });
    for (const url of ['/api/iris/seed', '/api/iris/operace/stara/znovu']) {
      expect((await volat(url)).statusCode).toBe(403);
    }
    expect(sit).not.toHaveBeenCalled();
    sit.mockResolvedValueOnce(metadata());
    const test = await volat('/api/iris/test');
    if (zapnuto) {
      expect(test.json()).toMatchObject({ fhir: { ok: true } });
      expect(test.json()).not.toHaveProperty('sql');
      expect(sit).toHaveBeenCalledTimes(1);
      expect(String(sit.mock.calls[0][0])).toBe('https://iris.invalid/fhir/metadata');
    } else {
      expect(test.statusCode).toBe(409);
      expect(sit).not.toHaveBeenCalled();
    }
    expect(sql).not.toHaveBeenCalled();
    for (const soubor of ['fhir-fronta.json', 'fhir-mapa.json', 'iris-ukazka']) {
      expect(existsSync(join(t.dir, soubor))).toBe(false);
    }
  });

  it('při uzamčení během testu spojení nesdělí výsledek odemčené relace', async () => {
    const { app, ucty, sit } = await priprava();
    const headers = ucty.hlavicky();
    const relace = ucty.sluzba.prihlaseny(headers.cookie.split('=')[1])!.relace;
    sit.mockImplementationOnce(async () => {
      ucty.sluzba.relace.zamknout(relace);
      return metadata();
    });
    const r = await app.inject({ method: 'POST', url: '/api/iris/test', headers });
    expect(r.statusCode).toBe(423);
    expect(r.json()).not.toHaveProperty('fhir');
  });

  it('ukázka má vlastní frontu, opakování a samostatný test SQL', async () => {
    const sql = vi.spyOn(IrisSql.prototype, 'sql').mockRejectedValue(new Error('Nedostupná ukázka'));
    const { app, t, iris, sit, cist, ucty, priZmene } = await priprava(true, true);
    const headers = ucty.hlavicky();
    expect((await cist('/api/iris/stav', headers)).json()).toMatchObject({ rezim: 'ukazka', demo: true });
    expect(priZmene).toHaveBeenCalledOnce();
    expect(iris.sync).toBeDefined();
    iris.sync!.soulad();
    expect(existsSync(join(t.dir, 'iris-ukazka', 'fhir-mapa.json'))).toBe(true);
    expect(existsSync(join(t.dir, 'fhir-mapa.json'))).toBe(false);
    expect((await app.inject({ method: 'POST', url: '/api/iris/operace/chybi/znovu', headers })).statusCode).toBe(404);
    sit.mockResolvedValueOnce(metadata());
    const r = await app.inject({ method: 'POST', url: '/api/iris/test', headers });
    expect(r.json()).toMatchObject({ sql: { ok: false }, fhir: { ok: true } });
    expect(sql).toHaveBeenCalledOnce();
  });
});

describe('Nemocniční přehled pro přihlášené oddělení', () => {
  const cesta = '/api/iris/ucinek';
  const subject = { reference: 'Patient/P1' };
  const navsteva = { resourceType: 'Encounter', id: 'E1', subject, status: 'finished', type: [kod('ekg')] };
  const spolecne = { resourceType: 'Observation', status: 'final', subject, encounter: { reference: 'Encounter/E1' } };
  const pred = { ...spolecne, id: 'O1', code: kod('fear-before'), valueInteger: 5 };
  const po = { ...spolecne, id: 'O2', code: kod('fear-after'), valueInteger: 0 };
  const dalsi = { total: 2, link: [{ relation: 'next', url: '?strana=2' }] };

  it('oddělí výsledky od nepovoleného oddělení ještě před dotazem na FHIR', async () => {
    const { app, cist, jina, sit } = await priprava();
    expect((await app.inject({ method: 'GET', url: cesta })).statusCode).toBe(401);
    expect((await cist(cesta, jina)).statusCode).toBe(403);
    expect(sit).not.toHaveBeenCalled();
  });

  it('při vypnuté integraci nespouští dotaz', async () => {
    const { sit, cist } = await priprava(false);
    expect((await cist(cesta)).json()).toMatchObject({ deti: 0, podle_vysetreni: [] });
    expect(sit).not.toHaveBeenCalled();
  });

  it('propojí obě stránky, zachová nulu, započte jen vyřešené prosby z oddělení a nevrací údaje pacienta', async () => {
    const { sit, cist, hlaseni } = await priprava();
    sit.mockResolvedValueOnce(strana([navsteva, pred], dalsi))
      .mockResolvedValueOnce(strana([navsteva, po], { total: 2 }));
    const vyreseno: Upozorneni = {
      id: 'resena', stav: 'vyreseno', volat: true, prosba: true, oddeleni, cas: '2026-01-11T09:00:00Z',
      nazev_zarizeni: 'Bruno', zarizeni: 'hugo-01', umisteni: 'Pokoj 1', uroven: 'info',
      popis: 'Soukromá prosba', citace: '', zdroj: 'medvidek', ponechat: false, eskalovano: false,
    };
    hlaseni.push(vyreseno, { ...vyreseno, oddeleni: 'EKG' }, { ...vyreseno, predchozi: true },
      { ...vyreseno, domov: true }, { ...vyreseno, stav: 'jde' });
    const r = await cist(cesta);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json()).toEqual({
      deti: 1, vyresene_prosby: 1, zdroj: 'fhir',
      podle_vysetreni: [{ vysetreni: 'ekg', pocet: 1, prumer_pred: 5, prumer_po: 0 }],
    });
    expect(sit).toHaveBeenCalledTimes(2);
  });

  it('měření různých pacientů ve stejné návštěvě nepropojí', async () => {
    const { sit, cist } = await priprava();
    sit.mockResolvedValueOnce(strana([navsteva, pred, { ...po, subject: { reference: 'Patient/P2' } }]));
    expect((await cist(cesta)).json()).toMatchObject({ deti: 0, podle_vysetreni: [] });
  });

  it('při chybě další stránky neukáže dílčí výsledek ani podrobnosti ze sítě', async () => {
    const { sit, cist } = await priprava();
    sit.mockResolvedValueOnce(strana([navsteva, pred, po], { ...dalsi, total: 3 }))
      .mockRejectedValueOnce(new Error('Soukromý údaj'));
    const r = await cist(cesta);
    expect(r.statusCode).toBe(502);
    expect(r.json()).toEqual({ chyba: 'Údaje z nemocničního systému nelze ověřit. Zkuste to znovu.' });
  });
});

describe('Přístup k nemocničním údajům dítěte', () => {
  const cesta = '/api/iris/pacienti';
  const historie = '/api/iris/historie';
  const profil = '/api/iris/profil';
  const rok = new Date().getUTCFullYear() - 7;
  const dite = {
    resourceType: 'Patient', id: 'Pt-1234', birthDate: rok + '-01-01',
    name: [{ given: ['Žofie'], family: 'Nezobrazovat' }],
  };
  const dotaz = { hledat: 'Žof', narozeni: dite.birthDate, oddeleni };
  const pacient = { patient: dite.id };
  const nova = { fhir_patient: dite.id, jmeno: 'Žofie', vek: '7', oddeleni, vysetreni: 'ekg' } as const;
  const vydani = {
    zarizeni: 'hugo-01', nazev_zarizeni: 'Bruno', oddeleni, umisteni: '', vysetreni: 'ekg',
    jazyk: 'cs', dite_jmeno: nova.jmeno, dite_vek: nova.vek, fhir_patient: dite.id,
  } as const;

  async function pripravit(zapnuto = true) {
    const s = await priprava(zapnuto);
    const post = (url: string, payload: object, headers = s.sestra) => s.app.inject({ method: 'POST', url, headers, payload });
    const relace = s.ucty.sluzba.prihlaseny(s.sestra.cookie.split('=')[1])!.relace;
    s.sit.mockImplementation(async (url) => strana(String(url).endsWith('/Patient/_search') ? [dite] : []));
    async function vyhledat() {
      const r = await post(cesta, dotaz);
      expect(r.statusCode).toBe(200);
      const fhir_vyber = r.json().pacienti[0].fhir_vyber as string;
      const vazba = s.iris.vyberPacienta.vybrat(relace.id, dite.id, fhir_vyber, nova.jmeno, nova.vek, oddeleni);
      return { odkaz: { ...pacient, fhir_vyber }, vazba };
    }
    return { ...s, post, relace, vyhledat };
  }

  it('při otevření formuláře ani u jiné stanice nehledá v nemocnici, nepoužije starý odkaz', async () => {
    const { cist, post, sit, jina, ucty } = await pripravit();
    expect((await post(cesta, { hledat: '' })).json()).toMatchObject({ zapnuto: true, pacienti: [] });
    expect((await post(cesta, { ...dotaz, oddeleni: 'EKG' })).json()).toMatchObject({ zapnuto: false, pacienti: [] });
    expect((await post(cesta, dotaz, jina)).statusCode).toBe(403);
    expect((await post(cesta, { hledat: 'Jana,Alena' })).statusCode).toBe(400);
    expect((await cist(cesta)).statusCode).toBe(410);
    expect((await cist(cesta + '/Pt-1234/historie')).statusCode).toBe(410);
    expect((await post(historie, pacient)).statusCode).toBe(409);
    expect((await post(profil, pacient)).statusCode).toBe(409);
    expect(sit).not.toHaveBeenCalled();
    expect(ucty.zaznamy).toHaveLength(0);
  });

  it('vypnutou integraci odliší bez přenosu dat', async () => {
    const { post, sit } = await pripravit(false);
    expect((await post(cesta, dotaz)).json()).toMatchObject({ zapnuto: false, pacienti: [] });
    expect(sit).not.toHaveBeenCalled();
  });

  it('i pro historii a profil vyžaduje tutéž relaci a nepíše jména, datum ani identifikátory do URL a auditu', async () => {
    const { post, sit, ucty } = await pripravit();
    const r = await post(cesta, dotaz);
    expect(r.statusCode).toBe(200);
    expect(r.headers['cache-control']).toBe('no-store');
    expect(r.json().pacienti).toMatchObject([{ jmeno: 'Žofie', oddeleni, narozeni: dite.birthDate }]);
    expect(r.body).not.toContain('Nezobrazovat');
    const odkaz = { ...pacient, fhir_vyber: r.json().pacienti[0].fhir_vyber };
    expect((await post(historie, pacient)).statusCode).toBe(409);
    expect((await post(historie, odkaz, ucty.hlavicky('sestra', [oddeleni]))).statusCode).toBe(409);
    expect((await post(historie, odkaz)).json()).toEqual([]);
    const navrh = await post(profil, odkaz);
    expect(navrh.json()).toMatchObject({ zpusob: 'sablona' });
    expect(navrh.body).not.toContain(dite.birthDate);
    expect(ucty.zaznamy.map((z) => z.akce)).toEqual(['iris_hledani', 'iris_historie', 'iris_profil']);
    expect(JSON.stringify(ucty.zaznamy)).not.toMatch(/Žof|Nezobrazovat|Pt-1234|01-01/);
    for (const [url, init] of sit.mock.calls) {
      expect(url).toMatch(/^https:\/\/iris\.invalid\/fhir\/[A-Za-z]+\/_search$/);
      expect(init?.method).toBe('POST');
    }
    const formular = new URLSearchParams(String(sit.mock.calls[0][1]?.body));
    expect(formular.get('given')).toBe('Žof');
    expect(formular.get('birthdate')).toBe(dite.birthDate);
  });

  it('kolegyně na témže oddělení může přečíst původní návštěvu, ale ne jinou se stejným pacientem', async () => {
    const { post, sit, ucty, jina, vyhledat, t } = await pripravit();
    const { odkaz, vazba } = await vyhledat();
    const kniha = t.f2.navstevy;
    const kolegyne = ucty.hlavicky('sestra', [oddeleni]);
    const stara = kniha.naplanovat(nova);
    const navsteva = kniha.naplanovat(nova, vazba).id;
    const propojeni = { ...pacient, navsteva };
    sit.mockClear();
    for (const body of [pacient, { ...pacient, navsteva: stara.id }, { ...odkaz, navsteva },
      { patient: 'odlisne-id', navsteva }, { ...pacient, navsteva: kniha.naplanovat({ ...nova, oddeleni: 'EKG' }, vazba).id }]) {
      expect((await post(historie, body)).statusCode).toBe(409);
    }
    expect((await post(profil, propojeni, jina)).statusCode).toBe(403);
    expect(sit).not.toHaveBeenCalled();
    expect((await post(historie, propojeni, kolegyne)).json()).toEqual([]);
    expect((await post(profil, { ...propojeni, zarizeni: 'hugo-01' }, kolegyne)).statusCode).toBe(200);
    kniha.vydat(vydani, navsteva);
    sit.mockClear();
    expect((await post(profil, { ...propojeni, zarizeni: 'hugo-02' })).statusCode).toBe(409);
    expect((await post(profil, { ...odkaz, zarizeni: 'hugo-01' })).statusCode).toBe(409);
    expect(sit).not.toHaveBeenCalled();
    expect((await post(profil, { ...propojeni, zarizeni: 'hugo-01' }, kolegyne)).statusCode).toBe(200);
    kniha.ukoncit('hugo-01');
    kniha.vydat(vydani, undefined, vazba);
    sit.mockClear();
    expect((await post(historie, propojeni)).statusCode).toBe(409);
    expect(sit).not.toHaveBeenCalled();
  });

  it('změna data u uložené návštěvy nedovolí čtení dalších údajů ani při shodě jména a věku', async () => {
    const { post, sit, vyhledat, t } = await pripravit();
    const { vazba } = await vyhledat();
    const navsteva = t.f2.navstevy.naplanovat(nova, vazba).id;
    sit.mockClear().mockResolvedValueOnce(strana([{ ...dite, birthDate: rok + '-01-02' }]));
    const r = await post(profil, { ...pacient, navsteva });
    expect(r.statusCode).toBe(409);
    expect(r.body).not.toMatch(/Žofie|Pt-1234/);
    expect(sit).toHaveBeenCalledTimes(1);
  });

  it.each(['vydání', 'uzavření', 'zamčení'])('zastaví další dotazy po změně během čtení pacienta – %s', async (zmena) => {
    const { post, sit, vyhledat, t, ucty, relace } = await pripravit();
    const { vazba } = await vyhledat();
    const navsteva = t.f2.navstevy.naplanovat(nova, vazba).id;
    sit.mockClear().mockImplementationOnce(async () => {
      if (zmena === 'vydání') t.f2.navstevy.vydat(vydani, navsteva);
      else if (zmena === 'uzavření') t.f2.navstevy.uzavrit(navsteva);
      else {
        ucty.sluzba.relace.zamknout(relace);
        ucty.sluzba.relace.odemknout(relace);
      }
      return strana([dite]);
    });
    expect((await post(historie, { ...pacient, navsteva })).statusCode).toBe(zmena === 'zamčení' ? 401 : 409);
    expect(sit).toHaveBeenCalledTimes(1);
  });

  it('opožděná neplatná odpověď nemůže zneplatnit novější výběr stejného pacienta', async () => {
    const { post, sit, vyhledat, iris, relace } = await pripravit();
    const { odkaz } = await vyhledat();
    let novy: string | undefined;
    sit.mockImplementationOnce(async () => {
      novy = (await vyhledat()).odkaz.fhir_vyber;
      return strana([]);
    });
    expect((await post(profil, odkaz)).statusCode).toBe(409);
    expect(iris.vyberPacienta.platnyVyber(relace.id, dite.id, novy)).toBe(true);
    expect((await post(profil, odkaz)).statusCode).toBe(409);
    expect((await post(historie, { ...pacient, fhir_vyber: novy })).statusCode).toBe(200);
  });

  it('při výpadku záznamu činností nečte ani neodesílá údaje', async () => {
    const { post, sit, ucty } = await pripravit();
    vi.spyOn(ucty.sluzba, 'zaznamPovinny').mockImplementation(() => { throw new Error('Důvěrná chyba'); });
    const r = await post(cesta, dotaz);
    expect(r.statusCode).toBe(500);
    expect(r.body).not.toContain('Důvěrná chyba');
    expect(sit).not.toHaveBeenCalled();
  });

  it('nevrací záznam ani nečte další údaje, když se během hledání obrazovka zamkla', async () => {
    const { post, sit, iris, ucty, relace } = await pripravit();
    sit.mockImplementationOnce(async () => {
      ucty.sluzba.relace.zamknout(relace);
      return strana([dite]);
    });
    const r = await post(cesta, dotaz);
    expect(r.statusCode).toBe(423);
    expect(r.body).not.toContain('Žofie');
    expect(sit).toHaveBeenCalledTimes(1);
    expect(iris.vyberPacienta.nabidnut(relace.id, dite.id)).toBe(false);
  });

  it('nevyloží změnu data narození jako stejné dítě a zneplatní původní volbu', async () => {
    const { post, sit, iris, relace, vyhledat } = await pripravit();
    const { odkaz } = await vyhledat();
    sit.mockClear().mockResolvedValueOnce(strana([{ ...dite, birthDate: rok + '-01-02' }]));
    expect((await post(profil, odkaz)).statusCode).toBe(409);
    expect(iris.vyberPacienta.nabidnut(relace.id, dite.id)).toBe(false);
    expect((await post(historie, odkaz)).statusCode).toBe(409);
    expect(sit).toHaveBeenCalledTimes(1);
  });

  it.each([
    [strana([]), 409], [strana([{ ...dite, active: false }]), 409], [strana([dite], { total: 2 }), 409],
    [strana([dite, dite]), 502], // Opakování téhož ID odmítne již klient FHIR.
  ] as const)('odvolá i dřívější volbu, není-li dítě jednoznačné a aktivní (příklad %#)', async (odpoved, stav) => {
    const { post, sit, iris, relace, vyhledat } = await pripravit();
    const { odkaz } = await vyhledat();
    sit.mockClear().mockResolvedValueOnce(odpoved);
    expect((await post(historie, odkaz)).statusCode).toBe(stav);
    expect(iris.vyberPacienta.nabidnut(relace.id, dite.id)).toBe(false);
    expect((await post(profil, odkaz)).statusCode).toBe(409);
    expect(sit).toHaveBeenCalledTimes(1);
  });

  it('nehlásí prázdnou historii při neúplném výpisu návštěv', async () => {
    const { post, sit, vyhledat } = await pripravit();
    const { odkaz } = await vyhledat();
    sit.mockImplementationOnce(async () => strana([dite])).mockResolvedValueOnce(strana([], { total: 15 }));
    expect((await post(historie, odkaz)).statusCode).toBe(502);
  });

  it('potlačí i poslední část historie, pokud relace mezitím skončila', async () => {
    const { post, sit, ucty, sestra, vyhledat } = await pripravit();
    const { odkaz } = await vyhledat();
    sit.mockResolvedValueOnce(strana([dite])).mockImplementationOnce(async () => {
      ucty.sluzba.relace.ukoncit(sestra.cookie.split('=')[1]);
      return strana([]);
    });
    expect((await post(historie, odkaz)).statusCode).toBe(401);
  });
});
