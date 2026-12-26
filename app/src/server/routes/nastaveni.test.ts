import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { pouzitUcty } from '../ucty/pristup.js';
import { testovaciServer, type TestovaciServer } from './testovaci-server.js';

const test = vi.hoisted(() => ({ historie: '' }));
vi.mock('../paths.js', async (puvodni) => ({
  ...await puvodni<typeof import('../paths.js')>(),
  get HISTORIE_LOG() { return test.historie; },
}));

let s: TestovaciServer;
beforeEach(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  s = await testovaciServer();
  test.historie = path.join(s.dir, 'historie.log');
});

afterEach(async () => {
  await s.app.close();
  pouzitUcty(undefined);
  fs.rmSync(s.dir, { recursive: true, force: true });
  fs.rmSync(path.dirname(s.ucty.soubor), { recursive: true, force: true });
  vi.unstubAllEnvs();
});

it('čte starou historii podle aktuálního oddělení a chrání hodnoty i před správcem', async () => {
  const radky = [
    'nastaveni | WIFI_PASS_SOUKROME | SOUKROME → SOUKROME',
    'hugo-01 | poznamka | SOUKROME → SOUKROME',
    'hugo-02 | DEFAULT_VOLUME | 25 → 45',
    'hugo-03 | umisteni | SOUKROME → SOUKROME',
  ];
  fs.writeFileSync(test.historie, radky.map((r) => '2026-01-02T03:04:05.000Z | ' + r).join('\n'));
  const sestra = s.ucty.hlavicky('sestra', ['Odběry']);
  const cti = (headers: { cookie: string }, dotaz = '') => s.app.inject({ url: '/api/historie' + dotaz, headers });
  const zaznamy = await cti(s.spravce);
  expect(zaznamy.statusCode).toBe(200);
  expect(zaznamy.headers['cache-control']).toBe('no-store');
  expect(zaznamy.json()).toHaveLength(4);
  expect(zaznamy.body).not.toContain('SOUKROME');
  expect((await cti(sestra)).json()).toMatchObject([{ zarizeni: 'hugo-01', pole: 'poznamka', stara: '***', nova: '***' }]);
  expect((await cti(sestra, '?zarizeni=hugo-02')).json()).toEqual([]);
  expect((await cti(sestra, '?zarizeni=nastaveni')).json()).toEqual([]);
  const soubor = s.soubory.devices;
  fs.writeFileSync(soubor, fs.readFileSync(soubor, 'utf8').replace('oddeleni: Odběry', 'oddeleni: EKG'));
  expect((await cti(sestra)).json()).toEqual([]);
});

it('neprozradí cestu při chybě čtení historie', async () => {
  fs.mkdirSync(test.historie);
  const r = await s.app.inject({ url: '/api/historie', headers: s.spravce });
  expect(r.statusCode).toBe(500);
  expect(r.json().chyba).toContain('oprávnění ke čtení');
  expect(r.body).not.toContain(s.dir);
});

it('do výchozích údajů ani do historie nepřenese údaje dítěte při vydání a vrácení', async () => {
  const vychozi = s.store.getSettings().vychozi;
  const ulozit = (payload: object) => s.app.inject({ url: '/api/nastaveni', method: 'PUT', headers: s.spravce, payload });
  for (const zmena of [{ CHILD_NAME: 'SOUKROME' }, { CHILD_AGE: '7' }]) {
    const chyba = await ulozit({ vychozi: { ...vychozi, ...zmena } });
    expect(chyba.statusCode).toBe(400);
    expect(chyba.json().chyba).toContain('při vydání');
    expect(chyba.body).not.toContain('SOUKROME');
  }
  expect((await ulozit({ oddeleni: ['Odběry', 'EKG'] })).statusCode).toBe(200);
  expect((await ulozit({ oddeleni: ['EKG'] })).statusCode).toBe(409);
  expect((await ulozit({ vychozi: { ...vychozi, DEFAULT_VOLUME: 44 } })).json().vychozi.DEFAULT_VOLUME).toBe(44);
  s.link.pripojene.add('hugo-01');
  const post = (akce: string, payload?: object) => s.app.inject({
    method: 'POST', url: '/api/zarizeni/hugo-01/' + akce, headers: s.sestra, payload,
  });
  const vydano = await post('vydat', { jmeno: 'SOUKROME', vek: '7', vysetreni: 'uzv', pas: true, zacit: false });
  expect(vydano.statusCode).toBe(200);
  expect(s.zarizeni()).toMatchObject({ CHILD_NAME: 'SOUKROME', CHILD_AGE: '7', pas: true });
  expect((await post('vratit')).statusCode).toBe(200);
  expect(s.zarizeni()).toMatchObject({ CHILD_NAME: '', CHILD_AGE: '', pas: false });
  expect(JSON.stringify(s.historie)).not.toContain('SOUKROME');
  expect(fs.readFileSync(s.soubory.settings, 'utf8')).not.toContain('SOUKROME');
});
