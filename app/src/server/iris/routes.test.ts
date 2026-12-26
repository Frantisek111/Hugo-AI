import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import Fastify from 'fastify';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { HUGO_CS } from '../../shared/iris.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import { testovaciFaze2 } from '../events/testovaci-jadro.js';
import { pouzitUcty } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import * as config from './config.js';
import { vytvoritIris } from './index.js';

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

async function priprava(zapnuto = true) {
  const app = Fastify();
  const t = testovaciFaze2();
  const ucty = testovaciUcty();
  const sestra = ucty.hlavicky('sestra', [oddeleni]);
  const jina = ucty.hlavicky('sestra', ['EKG']);
  const sit = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', sit);
  vi.spyOn(config, 'nactiIrisConfig').mockReturnValue({
    zapnuto, oddeleni, fhirUrl: 'https://iris.invalid/fhir', user: 'test', pass: 'test',
    sqlHost: '', sqlPort: 1972, namespace: 'TEST', demo: false,
  });
  const hlaseni: Upozorneni[] = [];
  const iris = vytvoritIris({
    dataDir: t.dir, kniha: t.f2.navstevy, upozorneni: () => hlaseni,
    zarizeni: t.jadro.getDevice, onChange: () => undefined,
  });
  uklid.push(async () => {
    iris.zastavit();
    await app.close();
    for (const slozka of [dirname(ucty.soubor), t.dir]) rmSync(slozka, { recursive: true, force: true });
  });
  await app.register(iris.routes);
  const cist = (url: string, headers = sestra) => app.inject({ method: 'GET', url, headers });
  return { app, t, iris, sit, ucty, sestra, jina, cist, hlaseni };
}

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
