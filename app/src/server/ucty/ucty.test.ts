/**
 * Účty od začátku do konce: skutečné cesty účtů, živé spojení a zařízení se stejnou pojistkou jako v index.ts.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { Heslo, NovyUzivatel, PrihlasovaciHeslo, PrvniSpravce, SpravovanyUcet, UcetSHeslem, type ZaznamCinnosti } from '../../shared/ucty.js';
import { zapsatCinnost } from '../audit.js';
import { registerFaze2 } from '../events/hooks.js';
import { davka, START, testovaciFaze2, udalost } from '../events/testovaci-jadro.js';
import * as mobil from '../mobil.js';
import { overInstalaci } from '../provoz/predStartem.js';
import { diagnostikaRoutes } from '../routes/diagnostika.js';
import { dnesRoutes } from '../routes/dnes.js';
import { exportRoutes } from '../routes/export.js';
import { firmwareRoutes } from '../routes/firmware.js';
import { nastaveniRoutes } from '../routes/nastaveni.js';
import { parovaniRoutes } from '../routes/parovani.js';
import { publishSse, stavRoutes } from '../routes/stav.js';
import { falesnyLink } from '../routes/testovaci-server.js';
import { zarizeniRoutes } from '../routes/zarizeni.js';
import { navstevyRoutes } from '../vysetreni/routes.js';
import { ZNAKY_HESLA } from './hesla.js';
import { spustitUcty } from './index.js';
import { overitPredZpracovanim, requireSpravce, tokenZCookie, uzivatelZRelace } from './pristup.js';
import { MAX_RELACE_MS, ZAMEK_MS } from './relace.js';
import { uctyRoutes } from './routes.js';
import { SluzbaUctu } from './sluzba.js';
import { HESLO, testovaciUcty } from './testovaci.js';
import { POSKOZENO, type Uzivatel } from './uloziste.js';

// živé spojení čte globální úložiště: dvě zařízení na dvou odděleních, jen v paměti
const sklad = vi.hoisted(() => ({ posluchaci: new Set<() => void>(), zarizeni: [] as any[] }));
vi.mock('../storage/index.js', async (puvodni) => {
  const skutecne = await puvodni<typeof import('../storage/index.js')>();
  const { faze2 } = await import('../events/hooks.js');
  const nastaveni = {
    oddeleni: ['Dětská chirurgie', 'EKG'], wifi_profily: [{ nazev: 'Oddělení', ssid: 'tajna-sit' }], hlasy: [],
    vychozi: { CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '' },
  };
  return {
    ...skutecne,
    storage: { start: () => async () => {}, requireDevice: (id: string) => sklad.zarizeni.find((d) => d.id === id) },
    getDevice: (id: string) => sklad.zarizeni.find((d) => d.id === id),
    onChange: (f: () => void) => { sklad.posluchaci.add(f); return () => { sklad.posluchaci.delete(f); }; },
    getSnapshot: () => ({
      nastaveni, zarizeni: sklad.zarizeni, chybySouboru: [], demo: false, cas: new Date().toISOString(),
      ...faze2.snapshot(), cekajiciNaParovani: [{ mac: 'AA:BB:CC:DD:EE:FF', fw: '1', ip: '192.168.1.9', rssi: -50, od: '' }],
      spojeni: { 'hugo-01': { pripojeno: true }, 'hugo-02': { pripojeno: true } },
    }),
  };
});

const apps: FastifyInstance[] = [];
const ctecky: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(ctecky.splice(0).map((z) => z()));
  await Promise.all(apps.splice(0).map((a) => a.close()));
});

const SPRAVCE = { jmeno: 'Marie Správná', osobni_cislo: 'A100', heslo: 'spravcovo-heslo', heslo2: 'spravcovo-heslo' };
const SESTRA = { jmeno: 'Jana Nováková', osobni_cislo: 'S200', role: 'sestra', oddeleni: ['Dětská chirurgie'] };

function sPohledem(sluzba: SluzbaUctu, cookie: string) {
  const revize = sluzba.stav(tokenZCookie({ headers: { cookie } })).revize_pohledu!;
  return { cookie, 'x-hugo-pohled': revize };
}

async function seznamUctu(app: FastifyInstance, headers: Record<string, string>) {
  const r = await app.inject({ url: '/api/uzivatele', headers });
  expect(r.statusCode).toBe(200);
  expect(r.headers['cache-control']).toBe('no-store');
  return SpravovanyUcet.array().parse(r.json());
}

async function server() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ucty-e2e-'));
  const hodiny = { ted: START };
  const auditSoubor = path.join(dir, 'audit.jsonl');
  const soubor = path.join(dir, 'uzivatele.json');
  const zaznamy: Omit<ZaznamCinnosti, 'cas'>[] = [];
  const sluzba = new SluzbaUctu({
    soubor, now: () => hodiny.ted, cost: 4,
    zapsat: (z) => { zaznamy.push(z); zapsatCinnost(z, auditSoubor); },
  });
  const f2 = testovaciFaze2();
  registerFaze2(f2.f2.hooks);
  f2.jadro.publishSse = publishSse;
  sklad.zarizeni.splice(0, sklad.zarizeni.length,
    { ...f2.zarizeni.get('hugo-01')!, oddeleni: 'Dětská chirurgie', umisteni: 'pokoj 12', CHILD_NAME: 'Ema', CHILD_AGE: '6', pamet: ['má psa Rexe'], poznamka: 'Ema nemá ráda jehly' },
    { ...f2.zarizeni.get('hugo-02')!, oddeleni: 'EKG', umisteni: 'pokoj 3', CHILD_NAME: 'Tomáš', CHILD_AGE: '9', pamet: [] });
  for (const d of sklad.zarizeni) f2.zarizeni.set(d.id, d);

  const app = Fastify();
  apps.push(app);
  const cesty: { method: string; url: string }[] = [];
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) if (method !== 'HEAD') cesty.push({ method, url: r.url });
  });
  // stejné pořadí jako spustitUcty v index.ts, jen s testovací službou a vlastním záznamem
  const { pouzitUcty, strazceApi } = await import('./pristup.js');
  pouzitUcty(sluzba);
  app.addHook('onRequest', strazceApi);
  app.addHook('preHandler', overitPredZpracovanim);
  await app.register(uctyRoutes(sluzba, { auditSoubor }));
  await app.register(stavRoutes);
  await app.register(f2.f2.routes);
  const link = falesnyLink();
  const store = {
    reload: () => {},
    getDevice: (id: string) => sklad.zarizeni.find((d) => d.id === id),
    requireDevice: (id: string) => sklad.zarizeni.find((d) => d.id === id),
  } as any;
  await app.register(zarizeniRoutes, { store, link, faze2: { noveDite: async () => {}, smazano: async () => {} } });
  await app.register(diagnostikaRoutes, { store, link, nactiPrepis: () => [], naposledy: () => '' });
  await app.register(parovaniRoutes, { spravce: {} as any, pristup: requireSpravce });
  await app.register(nastaveniRoutes, { store });
  await app.register(exportRoutes, { store });
  await app.register(firmwareRoutes, { slozka: path.join(dir, 'firmware'), adresaProMedvidka: () => undefined, portBrany: () => 3001, historie: () => {} });
  await app.register(dnesRoutes, { getUpozorneni: f2.f2.getUpozorneni, nactiPrepis: (id) => f2.f2.prepisy.nacti(id) });
  /** cesta, na které někdo zapomněl kontrolu */
  app.get('/api/zapomenuta', async () => ({ tajne: true }));

  const telaOdpovedi: string[] = [];
  const volat = async (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, cookie?: string, payload?: object) => {
    const r = await app.inject({ method, url, payload, headers: cookie ? { cookie } : {} });
    telaOdpovedi.push(r.body);
    return r;
  };
  const cookieZ = (r: Awaited<ReturnType<typeof volat>>) => String(r.headers['set-cookie']).split(';')[0];
  const stahnoutZaznam = async (cookie: string, filtr = '') => {
    const revize = sluzba.stav(tokenZCookie({ headers: { cookie } })).revize_pohledu!;
    const r = await app.inject({
      url: '/api/zaznam-cinnosti?format=csv' + (filtr ? '&' + filtr : ''),
      headers: { cookie, 'X-Hugo-Pohled': revize },
    });
    telaOdpovedi.push(r.body);
    return r;
  };
  const prihlasit = (osobni_cislo: string, heslo: string, cookie?: string) => volat('POST', '/api/ucet/prihlasit', cookie, { osobni_cislo, heslo });

  const zalozitSpravce = async () => {
    const r = await volat('POST', '/api/ucet/prvni-spravce', undefined, SPRAVCE);
    expect(r.statusCode, r.body).toBe(200);
    return cookieZ(r);
  };
  /** správce založí sestru, ta se přihlásí a změní si dočasné heslo */
  const zalozitSestru = async (spravce: string, udaje: object = SESTRA) => {
    const vytvorena = (await volat('POST', '/api/uzivatele', spravce, udaje)).json();
    const cookie = cookieZ(await prihlasit(vytvorena.uzivatel.osobni_cislo, vytvorena.docasne_heslo));
    const zmena = await volat('POST', '/api/ucet/zmenit-heslo', cookie, { stare: vytvorena.docasne_heslo, nove: 'sesterske-heslo' });
    expect(zmena.statusCode, zmena.body).toBe(200);
    return { cookie, id: vytvorena.uzivatel.id as string, docasne: vytvorena.docasne_heslo as string };
  };

  /** skutečné SSE spojení; `dalsi()` vrátí další událost kromě pingu, null = server spojení zavřel */
  let adresa = '';
  const sledovat = async (cookie: string) => {
    adresa ||= await app.listen({ host: '127.0.0.1', port: 0 });
    const odpoved = await fetch(`${adresa}/api/udalosti`, { headers: { cookie } });
    const ctecka = odpoved.body!.getReader();
    ctecky.push(async () => { await ctecka.cancel().catch(() => {}); });
    let zbytek = '';
    const dalsi = async (event?: string): Promise<{ event: string; data: any } | null> => {
      const limit = setTimeout(() => void ctecka.cancel(), 2_000);
      try {
        for (;;) {
          const konec = zbytek.indexOf('\n\n');
          if (konec >= 0) {
            const ramec = zbytek.slice(0, konec);
            zbytek = zbytek.slice(konec + 2);
            const m = /^event: (\w+)\ndata: (.*)$/s.exec(ramec)!;
            if (event ? m[1] === event : m[1] !== 'ping') return { event: m[1], data: JSON.parse(m[2]) };
            continue;
          }
          const { value, done } = await ctecka.read();
          if (done) return null;
          zbytek += new TextDecoder().decode(value, { stream: true });
        }
      } finally {
        clearTimeout(limit);
      }
    };
    return { status: odpoved.status, dalsi };
  };

  const volani = (zarizeni: string, citace: string, ted = hodiny.ted) => f2.f2.prijmout(zarizeni, davka(
    udalost({ typ: 'upozorneni', uroven: 'dulezite', popis: `popis ${citace}`, citace, volat: true }, ted)));

  return { app, cesty, sluzba, soubor, auditSoubor, hodiny, zaznamy, f2, link, volat, stahnoutZaznam, cookieZ, prihlasit, zalozitSpravce, zalozitSestru, sledovat, volani, telaOdpovedi };
}

describe('první spuštění', () => {
  it('telefon smí zjistit stav a přihlásit se, prvního správce vytvoří jen počítač Centra', async () => {
    const s = await server();
    const host = '192.168.1.50:5173';
    const headers = { host, origin: `http://${host}` };
    const povoleny = vi.spyOn(mobil, 'jeMobilniHost').mockImplementation((h) => h === host);
    try {
      expect((await s.app.inject({ url: '/api/ucet/stav', headers })).json().prvniSpusteni).toBe(true);
      const prvni = { method: 'POST' as const, url: '/api/ucet/prvni-spravce', payload: SPRAVCE };
      for (const odkud of [{ headers }, { remoteAddress: '192.168.1.51' }, { headers: { origin: 'http://cizi.example' } }]) {
        const r = await s.app.inject({ ...prvni, ...odkud });
        expect(r.statusCode).toBe(403);
        expect(r.headers['set-cookie']).toBeUndefined();
      }
      expect(s.sluzba.seznam()).toHaveLength(0);
      const mistni = await s.app.inject({ ...prvni, headers: { host: '[::1]:5173', origin: 'http://[::1]:5173' }, remoteAddress: '::1' });
      expect(mistni.statusCode).toBe(200);
      const { osobni_cislo, heslo } = SPRAVCE;
      const telefon = await s.app.inject({ method: 'POST', url: '/api/ucet/prihlasit', headers, payload: { osobni_cislo, heslo } });
      expect(telefon.statusCode).toBe(200);
      expect((await s.app.inject({ url: '/api/uzivatele', headers: { ...headers, cookie: s.cookieZ(telefon) } })).statusCode).toBe(403);
    } finally {
      povoleny.mockRestore();
    }
  });

  it('bez uživatelů funguje jen průvodce; první správce je rovnou přihlášený; podruhé 409', async () => {
    const s = await server();
    expect((await s.volat('GET', '/api/ucet/stav')).json()).toEqual({ prvniSpusteni: true, uzivatel: null, zamceno: false });
    for (const url of ['/api/stav', '/api/udalosti', '/api/uzivatele', '/api/upozorneni', '/api/zapomenuta']) {
      expect((await s.volat('GET', url)).statusCode, url).toBe(401);
    }
    expect((await s.volat('GET', '/%61pi/zapomenuta')).statusCode).toBe(401);
    expect((await s.volat('POST', '/api/ucet/prvni-spravce', undefined, { ...SPRAVCE, heslo2: 'jine-heslo' })).statusCode).toBe(400);

    const r = await s.volat('POST', '/api/ucet/prvni-spravce', undefined, SPRAVCE);
    expect(r.json()).toMatchObject({ prvniSpusteni: false, zamceno: false, uzivatel: { role: 'spravce', osobni_cislo: 'A100', musi_zmenit_heslo: false } });
    const cookie = String(r.headers['set-cookie']);
    expect(cookie).toMatch(/^hugo_relace=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict$/);
    expect((await s.volat('GET', '/api/stav', s.cookieZ(r))).statusCode).toBe(200);
    expect((await s.volat('POST', '/api/ucet/prvni-spravce', undefined, { ...SPRAVCE, osobni_cislo: 'B2' })).statusCode).toBe(409);
    expect(s.sluzba.seznam()).toHaveLength(1);
  });

  it('dva souběžné požadavky nezaloží dva správce', async () => {
    const s = await server();
    const kody = (await Promise.all(['X1', 'X2'].map((osobni_cislo) =>
      s.volat('POST', '/api/ucet/prvni-spravce', undefined, { ...SPRAVCE, osobni_cislo })))).map((r) => r.statusCode);
    expect(kody.sort()).toEqual([200, 409]);
    expect(s.sluzba.seznam()).toHaveLength(1);
  });

  it('poškozený soubor účtů NENÍ první spuštění', async () => {
    const soubor = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ucty-')), 'uzivatele.json');
    for (const obsah of ['', '{rozbité', '[{"id":1}]']) {
      fs.writeFileSync(soubor, obsah);
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});
      const sluzba = new SluzbaUctu({ soubor, cost: 4, zapsat: () => {} });
      log.mockRestore();
      expect(sluzba.stav(undefined)).toMatchObject({ prvniSpusteni: false });
      await expect(sluzba.prvniSpravce({ ...SPRAVCE }, undefined)).rejects.toMatchObject({ statusCode: 503 });
      await expect(sluzba.prihlasit('A100', 'x')).rejects.toMatchObject({ statusCode: 503 });
      expect(fs.readFileSync(soubor, 'utf8')).toBe(obsah);
    }
  });

  it('v aplikaci se heslo i PIN hashují bcryptem s cenou 12 a účty přežijí restart', async () => {
    const soubor = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ucty-')), 'uzivatele.json');
    const sluzba = new SluzbaUctu({ soubor, zapsat: () => {} });
    await sluzba.prvniSpravce({ ...SPRAVCE });
    const [u] = JSON.parse(fs.readFileSync(soubor, 'utf8'));
    expect(bcrypt.getRounds(u.heslo_hash)).toBe(12);
    expect(fs.readFileSync(soubor, 'utf8')).not.toContain(SPRAVCE.heslo);
    expect(new SluzbaUctu({ soubor, zapsat: () => {} }).stav(undefined).prvniSpusteni).toBe(false);
  }, 20_000);
});

describe('obnova účtů', () => {
  const spravce: Uzivatel = {
    id: 'puvodni-id', osobni_cislo: 'Archiv-1', jmeno: 'Zkušební správce', role: 'spravce', oddeleni: [],
    aktivni: true, musi_zmenit_heslo: true, vytvoreno: '2025-01-01', posledni_prihlaseni: null,
    heslo_hash: bcrypt.hashSync(SPRAVCE.heslo, 4), pin_hash: null,
  };
  const sestra: Uzivatel = { ...spravce, id: 'dalsi-id', osobni_cislo: 'Archiv-2', role: 'sestra', oddeleni: ['EKG'] };

  function priprav() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-obnova-uctu-'));
    onTestFinished(() => fs.rmSync(dir, { recursive: true, force: true }));
    const soubor = path.join(dir, 'uzivatele.json');
    const audit = path.join(dir, 'audit.jsonl');
    const spust = () => new SluzbaUctu({ soubor, cost: 4, zapsat: (z) => zapsatCinnost(z, audit) });
    return { dir, soubor, audit, spust };
  }

  it.each([
    ['prázdný seznam', []],
    ['stejné ID u správce a sestry', [spravce, { ...sestra, id: spravce.id }]],
    ['stejné osobní číslo u deaktivovaného účtu', [spravce, { ...sestra, osobni_cislo: ' ARCHIV-1 ', aktivni: false }]],
    ['neúplný druhý záznam', [spravce, { id: sestra.id }]],
    ['prázdné osobní číslo', [{ ...spravce, osobni_cislo: '   ' }]],
    ['prázdný identifikátor', [{ ...spravce, id: ' ' }]],
    ['jediný správce bez údaje pro ověření hesla', [{ ...spravce, heslo_hash: ' ' }]],
    ['osobní číslo mimo rozsah přihlášení', [{ ...spravce, osobni_cislo: 'x'.repeat(61) }]],
    ['samotná sestra', [sestra]],
    ['pouze deaktivovaný správce', [sestra, { ...spravce, aktivni: false }]],
  ] as const)('odmítne %s bez vrácení účtů, změny souboru nebo vypsání hodnot', async (_, ucty) => {
    const { soubor, audit, spust } = priprav();
    const obsah = JSON.stringify(ucty);
    fs.writeFileSync(soubor, obsah);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const app = Fastify();
      apps.push(app);
      const sluzba = await spustitUcty(app, spust());
      expect(sluzba.seznam()).toEqual([]);
      const stav = await app.inject('/api/ucet/stav');
      expect(stav.statusCode).toBe(200);
      expect(stav.json()).toEqual({ prvniSpusteni: false, uzivatel: null, zamceno: false });
      for (const [url, payload] of [
        ['/api/ucet/prvni-spravce', SPRAVCE],
        ['/api/ucet/prihlasit', { osobni_cislo: spravce.osobni_cislo, heslo: SPRAVCE.heslo }],
      ] as const) {
        const r = await app.inject({ method: 'POST', url, payload });
        expect(r.statusCode).toBe(503);
        expect(r.json()).toEqual({ chyba: POSKOZENO });
        expect(r.headers['set-cookie']).toBeUndefined();
      }
      expect(POSKOZENO).toContain('ověřené zálohy');
      expect(log).toHaveBeenCalledTimes(1);
      const vystup = JSON.stringify([log.mock.calls, POSKOZENO]);
      for (const udaj of [spravce.id, spravce.osobni_cislo, spravce.jmeno, spravce.heslo_hash, soubor]) {
        expect(vystup).not.toContain(udaj);
      }
      expect(fs.readFileSync(soubor, 'utf8')).toBe(obsah);
      expect(fs.existsSync(audit)).toBe(false);
    } finally { log.mockRestore(); }
  });

  it.each(['A', 'Archiv/'.padEnd(60, 'X')])('přihlásí obnoveného správce a ponechá dočasné heslo i deaktivovaný účet (%#)', async (cislo) => {
    const { soubor, spust } = priprav();
    const stary = { ...spravce, osobni_cislo: cislo };
    const puvodni = [stary, { ...sestra, aktivni: false }];
    fs.writeFileSync(soubor, JSON.stringify(puvodni));
    const app = Fastify();
    apps.push(app);
    const sluzba = await spustitUcty(app, spust());
    expect(sluzba.seznam()).toHaveLength(2);
    expect(JSON.parse(fs.readFileSync(soubor, 'utf8'))).toEqual(puvodni);
    const r = await app.inject({
      method: 'POST', url: '/api/ucet/prihlasit',
      payload: { osobni_cislo: `  ${cislo.toLowerCase()}  `, heslo: SPRAVCE.heslo },
    });
    expect(r.statusCode).toBe(200);
    expect(r.json().uzivatel).toMatchObject({ osobni_cislo: cislo, role: 'spravce', musi_zmenit_heslo: true });
    expect(spust().seznam()).toHaveLength(2);
  });

  it('odmítne prázdné a příliš dlouhé číslo bez vypsání hodnoty nebo zápisu', async () => {
    const { soubor, audit, spust } = priprav();
    const obsah = JSON.stringify([{ ...spravce, osobni_cislo: 'Archiv/'.padEnd(60, 'X') }]);
    fs.writeFileSync(soubor, obsah);
    const app = Fastify();
    apps.push(app);
    await spustitUcty(app, spust());
    for (const osobni_cislo of ['   ', 'Archiv/'.padEnd(61, 'X')]) {
      const r = await app.inject({
        method: 'POST', url: '/api/ucet/prihlasit', payload: { osobni_cislo, heslo: SPRAVCE.heslo },
      });
      expect(r.statusCode).toBe(400);
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(r.json().pole.osobni_cislo).toMatch(/osobní číslo/i);
      expect(r.body).not.toContain('Archiv/');
    }
    expect(fs.readFileSync(soubor, 'utf8')).toBe(obsah);
    expect(fs.existsSync(audit)).toBe(false);
  });

  it('nepřepíše soubor, který se objeví po otevření průvodce', async () => {
    const { soubor, spust } = priprav();
    const sluzba = spust();
    expect(sluzba.stav(undefined).prvniSpusteni).toBe(true);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      fs.writeFileSync(soubor, '[]');
      await expect(sluzba.prvniSpravce(SPRAVCE)).rejects.toMatchObject({ statusCode: 503 });
      expect(sluzba.stav(undefined).prvniSpusteni).toBe(false);
      expect(fs.readFileSync(soubor, 'utf8')).toBe('[]');
    } finally { log.mockRestore(); }
  });

  it('neúspěšné přihlášení před nastavením nezablokuje první spuštění po restartu', async () => {
    const { dir, audit, spust } = priprav();
    fs.writeFileSync(path.join(dir, 'nastaveni.yaml'), '{}');
    fs.writeFileSync(path.join(dir, 'zarizeni.yaml'), 'zarizeni: []');
    const sluzba = spust();
    const porovnani = vi.spyOn(bcrypt, 'compare');
    try {
      for (let i = 0; i < 5; i++) await expect(sluzba.prihlasit('X1', 'x')).rejects.toMatchObject({ statusCode: 401 });
      await expect(sluzba.prihlasit('X1', 'x')).rejects.toMatchObject({ statusCode: 429 });
      expect(porovnani).toHaveBeenCalledTimes(5);
    } finally { porovnani.mockRestore(); }
    expect(fs.existsSync(audit)).toBe(false);
    expect(overInstalaci(dir, dir).ucty).toBe(false);
    const poRestartu = spust();
    expect(poRestartu.stav(undefined).prvniSpusteni).toBe(true);
    await poRestartu.prvniSpravce(SPRAVCE);
    await expect(poRestartu.prihlasit('X1', 'x')).rejects.toMatchObject({ statusCode: 401 });
    expect(fs.readFileSync(audit, 'utf8')).toContain('prihlaseni_neuspesne');
  });
});

describe('přihlášení', () => {
  it('měří celé heslo v bajtech UTF-8 a ponechá mezery i krátké heslo stávajícího účtu', () => {
    expect(PrihlasovaciHeslo.parse(' x ')).toBe(' x ');
    expect(Heslo.safeParse(' x ').success).toBe(false);
    for (const presne of ['a'.repeat(72), ` ${'ř'.repeat(35)} `, '🐻'.repeat(18)]) {
      expect(Buffer.byteLength(presne)).toBe(72);
      for (const schema of [PrihlasovaciHeslo, Heslo]) {
        expect(schema.parse(presne)).toBe(presne);
        expect(schema.safeParse(presne + 'a').success).toBe(false);
      }
    }
  });

  it('vrací českou chybu u správného pole a nezkrátí přihlašovací údaje ani při odemčení', async () => {
    const s = await server();
    const dlouhe = 'ř'.repeat(37);
    const chybaHesla = 'Heslo je příliš dlouhé. Limit je 72 bajtů. Písmeno „ř“ zabere dva.';
    const chybaPinu = 'Zadejte čtyřmístný PIN.';
    const odmitne = async (cesta: string, vstup: object, pole: string, chyba: string, cookie?: string) => {
      const r = await s.volat('POST', '/api/ucet/' + cesta, cookie, vstup);
      expect(r.statusCode).toBe(400);
      expect(r.json()).toEqual({ chyba, pole: { [pole]: chyba } });
      expect(r.headers['set-cookie']).toBeUndefined();
    };
    await odmitne('prvni-spravce', { ...SPRAVCE, heslo: dlouhe, heslo2: dlouhe }, 'heslo', chybaHesla);
    const cookie = await s.zalozitSpravce();
    for (const heslo of ['a'.repeat(73), dlouhe, 'x'.repeat(201)]) {
      await odmitne('prihlasit', { osobni_cislo: SPRAVCE.osobni_cislo, heslo }, 'heslo', chybaHesla);
    }
    await odmitne('zmenit-heslo', { stare: dlouhe, nove: SPRAVCE.heslo }, 'stare', chybaHesla, cookie);
    await odmitne('zmenit-heslo', { stare: SPRAVCE.heslo, nove: dlouhe }, 'nove', chybaHesla, cookie);
    await odmitne('pin', { pin: '0123', heslo: dlouhe }, 'heslo', chybaHesla, cookie);
    await odmitne('pin', { pin: '01234', heslo: SPRAVCE.heslo }, 'pin', chybaPinu, cookie);
    expect((await s.volat('POST', '/api/ucet/pin', cookie, { pin: '0123', heslo: SPRAVCE.heslo })).statusCode).toBe(200);
    await s.volat('POST', '/api/ucet/zamknout', cookie);
    await odmitne('odemknout', { heslo: dlouhe }, 'heslo', chybaHesla, cookie);
    for (const pin of ['01234', '0x123', ' 0123', '012']) {
      await odmitne('odemknout', { pin }, 'pin', chybaPinu, cookie);
    }
    expect((await s.volat('GET', '/api/ucet/stav', cookie)).json().zamceno).toBe(true);
    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, { pin: '0123' })).json().zamceno).toBe(false);
  });

  it('pro prvního správce i další účty zachová původní formát a délku 2 až 30 znaků', () => {
    for (const [osobni_cislo, platne] of [
      ['A', false], ['A1', true], ['A'.repeat(30), true], ['A'.repeat(31), false], ['Archiv/1', false],
    ] as const) {
      expect(PrvniSpravce.safeParse({ ...SPRAVCE, osobni_cislo }).success).toBe(platne);
      expect(NovyUzivatel.safeParse({ ...SESTRA, osobni_cislo }).success).toBe(platne);
    }
  });

  it('osobní číslo bez ohledu na velikost písmen; špatné heslo i neznámý účet stejná hláška', async () => {
    const s = await server();
    await s.zalozitSpravce();
    expect((await s.prihlasit('a100', SPRAVCE.heslo)).statusCode).toBe(200);
    const spatne = await s.prihlasit('A100', 'neco-jineho');
    const neznamy = await s.prihlasit('Z999', 'neco-jineho');
    expect([spatne.statusCode, neznamy.statusCode]).toEqual([401, 401]);
    expect(spatne.json()).toEqual(neznamy.json());
    expect(spatne.headers['set-cookie']).toBeUndefined();
  });

  it('neznámý účet stojí stejné bcrypt porovnání', async () => {
    const s = await server();
    await s.zalozitSpravce();
    const spy = vi.spyOn(bcrypt, 'compare');
    await s.prihlasit('Z999', 'neco-jineho');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(bcrypt.getRounds(spy.mock.calls[0][1] as string)).toBe(4);
    spy.mockRestore();
  });

  it('5 špatných pokusů → 5 minut 429 i se správným heslem; jiný účet funguje', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    await s.zalozitSestru(spravce);
    for (let i = 0; i < 5; i++) expect((await s.prihlasit('A100', 'spatne-heslo')).statusCode).toBe(401);
    const r = await s.prihlasit('a100', SPRAVCE.heslo);
    expect([r.statusCode, r.json().chyba]).toEqual([429, 'Příliš mnoho pokusů. Zkuste to za 5 minut.']);
    expect((await s.prihlasit('S200', 'sesterske-heslo')).statusCode).toBe(200);
    s.hodiny.ted += 5 * 60_000 - 1;
    expect((await s.prihlasit('A100', SPRAVCE.heslo)).statusCode).toBe(429);
    s.hodiny.ted += 2;
    expect((await s.prihlasit('A100', SPRAVCE.heslo)).statusCode).toBe(200);
  });

  it('souběžné pokusy limit neobejdou', async () => {
    const s = await server();
    await s.zalozitSpravce();
    const kody = (await Promise.all(Array.from({ length: 20 }, () => s.prihlasit('A100', 'spatne-heslo')))).map((r) => r.statusCode);
    expect(kody.filter((k) => k === 401)).toHaveLength(5);
    expect(kody.filter((k) => k === 429)).toHaveLength(15);
  });

  it('text zadaný do pole pro osobní číslo se do záznamu nedostane', async () => {
    const s = await server();
    await s.zalozitSpravce();
    await s.prihlasit('moje-tajne-heslo', 'x');
    expect(JSON.stringify(s.zaznamy)).not.toContain('moje-tajne-heslo');
    expect(s.zaznamy.at(-1)).toMatchObject({ uzivatel: null, akce: 'prihlaseni_neuspesne' });
  });

  it('nové přihlášení na stejném počítači ukončí předchozí relaci; odhlášení smaže cookie', async () => {
    const s = await server();
    const prvni = await s.zalozitSpravce();
    const druha = s.cookieZ(await s.prihlasit('A100', SPRAVCE.heslo, prvni));
    expect((await s.volat('GET', '/api/stav', prvni)).statusCode).toBe(401);
    const odhlaseni = await s.volat('POST', '/api/ucet/odhlasit', druha);
    expect(odhlaseni.statusCode).toBe(204);
    expect(odhlaseni.headers['set-cookie']).toBe('hugo_relace=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0');
    expect((await s.volat('GET', '/api/stav', druha)).statusCode).toBe(401);
  });

  it('relace skončí nejpozději po 12 hodinách i s aktivitou', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    for (let t = 0; t < MAX_RELACE_MS - 600_000; t += 600_000) {
      s.hodiny.ted += 600_000;
      expect((await s.volat('POST', '/api/ucet/aktivita', cookie)).statusCode).toBe(204);
    }
    s.hodiny.ted += 600_000;
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(401);
  });

  it('cizí stránka se nepřihlásí ani s cookie nic neudělá', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    for (const headers of [{ origin: 'http://evil.example', cookie }, { 'sec-fetch-site': 'cross-site', cookie }, { host: 'evil.example', cookie }]) {
      const r = await s.app.inject({ method: 'POST', url: '/api/uzivatele', headers, payload: SESTRA });
      expect(r.statusCode).toBe(403);
    }
    expect(s.sluzba.seznam()).toHaveLength(1);
  });
});

describe('pohled přihlášeného účtu', () => {
  const zprava = { chyba: 'Přihlášení nebo oprávnění se změnilo. Obnovte účet a zkuste to znovu.' };

  it('přepnutí v jiné kartě odmítne starý pohled i pro odhlášení, bez údajů a bez zápisu', async () => {
    const s = await server();
    const stary = { 'X-Hugo-Pohled': 'neplatna-hodnota' };
    const prvni = await s.app.inject({ method: 'POST', url: '/api/ucet/prvni-spravce', headers: stary, payload: SPRAVCE });
    const revize = prvni.json().revize_pohledu;
    expect(revize).toMatch(/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/);
    await s.zalozitSestru(s.cookieZ(prvni));
    const dalsi = await s.app.inject({
      method: 'POST', url: '/api/ucet/prihlasit', headers: { ...stary, cookie: s.cookieZ(prvni) },
      payload: { osobni_cislo: SESTRA.osobni_cislo, heslo: 'sesterske-heslo' },
    });
    const cookie = s.cookieZ(dalsi);
    const headers = { cookie, 'X-Hugo-Pohled': revize };
    const aktualni = dalsi.json().revize_pohledu;
    expect(aktualni).not.toBe(revize);
    expect((await s.app.inject({ url: '/api/ucet/stav', headers })).json().revize_pohledu).toBe(aktualni);
    const soubor = fs.readFileSync(s.soubor);
    const pocet = s.zaznamy.length;
    s.hodiny.ted += ZAMEK_MS - 1;
    for (const [method, url] of [
      ['GET', '/api/stav'], ['POST', '/api/uzivatele'], ['POST', '/api/ucet/aktivita'],
      ['POST', '/api/ucet/zamknout'], ['POST', '/api/ucet/odemknout'], ['POST', '/api/ucet/odhlasit'],
    ] as const) {
      const r = await s.app.inject({ method, url, headers, payload: method === 'POST' ? SESTRA : undefined });
      expect(r.statusCode, url).toBe(409);
      expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
      expect(r.headers['set-cookie']).toBeUndefined();
      expect(r.json()).toEqual(zprava);
    }
    expect(fs.readFileSync(s.soubor).equals(soubor)).toBe(true);
    expect(s.zaznamy).toHaveLength(pocet);
    expect(JSON.stringify(s.zaznamy)).not.toContain(aktualni);
    expect((await s.app.inject({ url: '/api/stav', headers: { 'X-Hugo-Pohled': aktualni } })).statusCode).toBe(401);
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    s.hodiny.ted++;
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(423);
  });

  it('zámek zachová pohled, ale odemčení vymění neveřejný klíč a změna oddělení předběhne odběratele', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie, id } = await s.zalozitSestru(spravce);
    const relace = s.sluzba.relace.najit(tokenZCookie({ headers: { cookie } }))!;
    const { id: puvodni, revizePohledu: revize } = relace;
    const headers = { cookie, 'x-hugo-pohled': revize };
    const zamek = await s.app.inject({ method: 'POST', url: '/api/ucet/zamknout', headers });
    expect(zamek.json()).toMatchObject({ zamceno: true, revize_pohledu: revize });
    expect(zamek.body).not.toContain(puvodni);
    expect((await s.app.inject({ url: '/api/stav', headers })).statusCode).toBe(423);
    const sse = await s.sledovat(cookie);
    expect((await sse.dalsi('snapshot'))!.data.zamceno).toBe(true);
    const odemceni = await s.app.inject({ method: 'POST', url: '/api/ucet/odemknout', headers, payload: { heslo: 'sesterske-heslo' } });
    expect(odemceni.json()).toMatchObject({ zamceno: false, revize_pohledu: revize });
    expect(relace.id).not.toBe(puvodni);
    expect(odemceni.body).not.toContain(relace.id);
    const oznamene: string[] = [];
    relace.odberatele.add({ obnovit: () => oznamene.push(relace.revizePohledu), zavrit: () => {} });
    await s.volat('PUT', '/api/uzivatele/' + id, spravce, { oddeleni: ['EKG'] });
    expect(relace.revizePohledu).not.toBe(revize);
    expect(oznamene).toEqual([relace.revizePohledu]);
    expect((await s.app.inject({ url: '/api/stav', headers })).json()).toEqual(zprava);
    const aktualni = await s.app.inject({ url: '/api/stav', headers: { cookie, 'x-hugo-pohled': relace.revizePohledu } });
    expect(aktualni.json().zarizeni).toMatchObject([{ oddeleni: 'EKG' }]);
  });

  it.each([
    ['zamčení', 423], ['zamčení a odemčení', 409], ['změna práv', 409], ['odhlášení', 401],
  ] as const)('zastaví zápis i bez hlavičky při změně během čtení těla (%s)', async (zmena, kod) => {
    const app = Fastify();
    apps.push(app);
    const s = testovaciUcty();
    const spravce = s.uzivatel();
    const { token, relace } = s.sluzba.relace.vytvorit(spravce.id);
    const soubor = fs.readFileSync(s.soubor);
    // Po ověření hlaviček už tělo dorazilo, obsluha cesty ještě nezačala.
    app.addHook('preValidation', async () => {
      if (zmena === 'odhlášení') s.sluzba.relace.ukoncit(token);
      else if (zmena === 'změna práv') s.sluzba.relace.obnovitUzivatele(spravce.id);
      else {
        s.sluzba.relace.zamknout(relace);
        if (zmena === 'zamčení a odemčení') s.sluzba.relace.odemknout(relace);
      }
    });
    await spustitUcty(app, s.sluzba);
    const r = await app.inject({ method: 'POST', url: '/api/uzivatele', headers: { cookie: 'hugo_relace=' + token }, payload: SESTRA });
    expect(r.statusCode).toBe(kod);
    if (kod === 409) expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
    expect(fs.readFileSync(s.soubor).equals(soubor)).toBe(true);
    expect(s.zaznamy).toEqual([]);
  });

  it.each([
    ['vytvoření', '/api/uzivatele', SESTRA, 409],
    ['reset', '/api/uzivatele/:id/reset-hesla', undefined, 401],
    ['heslo', '/api/ucet/zmenit-heslo', { stare: HESLO, nove: 'jine-testovaci-heslo' }, 423],
    ['PIN', '/api/ucet/pin', { heslo: HESLO, pin: '7316' }, 409],
  ] as const)('ověří původního uživatele i po výpočtu nového hashe (%s)', async (akce, cesta, payload, kod) => {
    const s = testovaciUcty();
    const spravce = s.uzivatel();
    const druhy = s.uzivatel();
    const cil = s.uzivatel('sestra', ['EKG']);
    const { token, relace } = s.sluzba.relace.vytvorit(spravce.id);
    const app = Fastify();
    apps.push(app);
    await spustitUcty(app, s.sluzba);
    const hesla = await import('./hesla.js');
    const hashovat = hesla.hashovat;
    let soubor = fs.readFileSync(s.soubor);
    const spy = vi.spyOn(hesla, 'hashovat').mockImplementationOnce(async (vstup, cena) => {
      const vysledek = await hashovat(vstup, cena);
      if (akce === 'vytvoření') {
        s.sluzba.upravit(s.sluzba.seznam().find((u) => u.id === druhy.id)!, spravce.id, { role: 'sestra', oddeleni: ['EKG'] });
        soubor = fs.readFileSync(s.soubor); // změna role je jediný oprávněný zápis
      } else if (akce === 'reset') s.sluzba.relace.ukoncit(token);
      else {
        s.sluzba.relace.zamknout(relace);
        if (akce === 'PIN') s.sluzba.relace.odemknout(relace);
      }
      return vysledek;
    });
    onTestFinished(() => { spy.mockRestore(); });
    const url = cesta.replace(':id', cil.id);
    const headers: Record<string, string> = { cookie: 'hugo_relace=' + token, 'x-hugo-pohled': relace.revizePohledu };
    if (akce === 'reset') {
      headers['x-hugo-ucet'] = (await seznamUctu(app, headers)).find((u) => u.id === cil.id)!.revize_uctu;
    }
    const r = await app.inject({ method: 'POST', url, headers, payload });
    expect(spy).toHaveBeenCalledOnce();
    expect(r.statusCode).toBe(kod);
    if (kod === 409) {
      expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
      expect(r.json()).toEqual(zprava);
    }
    expect(r.body).not.toContain('docasne_heslo');
    expect(fs.readFileSync(s.soubor).equals(soubor)).toBe(true);
    expect(s.zaznamy.map((z) => z.akce)).toEqual(akce === 'vytvoření' ? ['uzivatel_upraven'] : []);
  });

  it.each([false, true])('souběžný reset nepřepíše první dokončenou změnu a nevyžádá obnovu účtu správce (revize %s)', async (sRevizi) => {
    const s = testovaciUcty();
    const prvni: Record<string, string> = s.hlavicky();
    const druhy = s.uzivatel();
    const cil = s.uzivatel('sestra', ['EKG']);
    const app = Fastify();
    apps.push(app);
    await spustitUcty(app, s.sluzba);
    const url = `/api/uzivatele/${cil.id}/reset-hesla`;
    const dalsi: Record<string, string> = s.relaceZa(druhy);
    if (sRevizi) {
      for (const h of [prvni, dalsi]) {
        Object.assign(h, sPohledem(s.sluzba, h.cookie));
        h['x-hugo-ucet'] = (await seznamUctu(app, h)).find((u) => u.id === cil.id)!.revize_uctu;
      }
      expect(prvni['x-hugo-ucet']).toBe(dalsi['x-hugo-ucet']);
    }
    const hesla = await import('./hesla.js');
    const hashovat = hesla.hashovat;
    let uspesneHeslo = '';
    let ulozeno: Buffer | undefined;
    // Druhý správce dokončí reset, zatímco první ještě čeká na výsledek výpočtu.
    const spy = vi.spyOn(hesla, 'hashovat').mockImplementationOnce(async (vstup, cena) => {
      const vysledek = await hashovat(vstup, cena);
      const hotovo = await app.inject({ method: 'POST', url, headers: dalsi });
      expect(hotovo.statusCode).toBe(200);
      if (sRevizi) {
        const { uzivatel } = UcetSHeslem.parse(hotovo.json());
        expect(uzivatel.id).toBe(cil.id);
        expect(uzivatel.revize_uctu).not.toBe(dalsi['x-hugo-ucet']);
      }
      uspesneHeslo = hotovo.json().docasne_heslo;
      ulozeno = fs.readFileSync(s.soubor);
      return vysledek;
    });
    onTestFinished(() => { spy.mockRestore(); });
    const r = await app.inject({ method: 'POST', url, headers: prvni });
    expect(r.statusCode).toBe(409);
    expect(r.headers['x-hugo-obnovit-ucet']).toBeUndefined();
    expect(r.json()).toEqual({ chyba: 'Účet se mezitím změnil. Před dalším pokusem zkontrolujte jeho stav.' });
    expect(s.zaznamy).toHaveLength(1);
    expect(s.zaznamy).toMatchObject([{ akce: 'heslo_reset', uzivatel: { id: druhy.id } }]);
    expect(ulozeno?.equals(fs.readFileSync(s.soubor))).toBe(true);
    expect(uspesneHeslo).toHaveLength(12);
    const prihlaseni = await s.sluzba.prihlasit(cil.osobni_cislo, uspesneHeslo);
    expect(prihlaseni.stav.uzivatel).toMatchObject({ id: cil.id, musi_zmenit_heslo: true });
  });

  it('po změně pohledu během ověření hesla zůstane zamčeno', async () => {
    const s = testovaciUcty();
    const { token, relace } = s.sluzba.relace.vytvorit(s.uzivatel().id);
    s.sluzba.relace.zamknout(relace);
    const app = Fastify();
    apps.push(app);
    await spustitUcty(app, s.sluzba);
    const hesla = await import('./hesla.js');
    const sedi = hesla.sedi;
    const spy = vi.spyOn(hesla, 'sedi').mockImplementationOnce(async (vstup, hash) => {
      const shoda = await sedi(vstup, hash);
      s.sluzba.relace.obnovitUzivatele(relace.uzivatelId);
      return shoda;
    });
    onTestFinished(() => { spy.mockRestore(); });
    const headers = { cookie: 'hugo_relace=' + token, 'x-hugo-pohled': relace.revizePohledu };
    const r = await app.inject({ method: 'POST', url: '/api/ucet/odemknout', headers, payload: { heslo: HESLO } });
    expect(r.statusCode).toBe(409);
    expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
    expect(relace.zamceno).toBe(true);
    expect(s.zaznamy).toEqual([]);
  });
});

describe('revize spravovaného účtu', () => {
  it('předá heslo s přesným příjemcem a revizi jen do správy účtů', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const headers = sPohledem(s.sluzba, cookie);
    const [spravce] = await seznamUctu(s.app, headers);
    const r = await s.app.inject({ method: 'POST', url: '/api/uzivatele', headers, payload: SESTRA });
    expect(r.statusCode).toBe(200);
    const { uzivatel, docasne_heslo } = UcetSHeslem.parse(r.json());
    expect(uzivatel).toMatchObject({ ...SESTRA, musi_zmenit_heslo: true });
    expect(uzivatel.revize_uctu).not.toBe(spravce.revize_uctu);
    expect(uzivatel.revize_uctu).not.toBe(headers['x-hugo-pohled']);
    const seznam = await seznamUctu(s.app, headers);
    expect(seznam).toEqual(expect.arrayContaining([spravce, uzivatel]));
    expect(SpravovanyUcet.safeParse({ ...uzivatel, revize_uctu: '1' }).success).toBe(false);
    expect(SpravovanyUcet.safeParse({ ...uzivatel, heslo_hash: 'x' }).success).toBe(false);
    for (const heslo of ['a'.repeat(11), 'b'.repeat(13), 'c'.repeat(11) + '!']) {
      expect(UcetSHeslem.safeParse({ uzivatel, docasne_heslo: heslo }).success).toBe(false);
    }

    const snimek = await (await s.sledovat(cookie)).dalsi('snapshot');
    expect(snimek).not.toBeNull();
    const mimoSpravu = [
      (await s.volat('GET', '/api/uzivatele', cookie)).body,
      (await s.volat('GET', '/api/ucet/stav', cookie)).body,
      (await s.volat('GET', '/api/stav', cookie)).body,
      JSON.stringify(snimek), JSON.stringify(s.zaznamy),
      fs.readFileSync(s.soubor, 'utf8'), fs.readFileSync(s.auditSoubor, 'utf8'),
    ].join('\n');
    for (const hodnota of ['revize_uctu', uzivatel.revize_uctu, spravce.revize_uctu, docasne_heslo]) {
      expect(mimoSpravu.includes(hodnota)).toBe(false);
    }
  });

  it('při resetu vrátí příjemce z vlastního zápisu i po další změně před odpovědí', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const pohled = sPohledem(s.sluzba, cookie);
    const vytvoreni = await s.app.inject({ method: 'POST', url: '/api/uzivatele', headers: pohled, payload: SESTRA });
    const { uzivatel: pred } = UcetSHeslem.parse(vytvoreni.json());
    const upravit = s.sluzba.uloziste.upravit.bind(s.sluzba.uloziste);
    const zapis = vi.spyOn(s.sluzba.uloziste, 'upravit').mockImplementationOnce((id, zmena) => {
      const ulozeny = upravit(id, zmena);
      upravit(id, { jmeno: 'Pozdější úprava' });
      return ulozeny;
    });
    onTestFinished(() => { zapis.mockRestore(); });
    const url = `/api/uzivatele/${pred.id}/reset-hesla`;
    const headers = { ...pohled, 'x-hugo-ucet': pred.revize_uctu };
    const r = await s.app.inject({ method: 'POST', url, headers });
    expect(r.statusCode).toBe(200);
    const { uzivatel } = UcetSHeslem.parse(r.json());
    // Změnilo se jen heslo. I při totožných veřejných údajích jde o jinou revizi.
    expect(uzivatel.revize_uctu).not.toBe(pred.revize_uctu);
    expect(uzivatel).toEqual({ ...pred, revize_uctu: uzivatel.revize_uctu });
    const nyni = (await seznamUctu(s.app, pohled)).find((u) => u.id === pred.id)!;
    expect(nyni.jmeno).toBe('Pozdější úprava');
    expect(nyni.revize_uctu).not.toBe(uzivatel.revize_uctu);
  });

  it('po změně jiným správcem odmítne starou i chybějící revizi před zápisem a výpočtem hesla', async () => {
    const s = await server();
    const prvni = await s.zalozitSpravce();
    const druhy = await s.zalozitSestru(prvni, { ...SESTRA, osobni_cislo: 'A2', role: 'spravce', oddeleni: [] });
    const cil = await s.zalozitSestru(prvni);
    const pohled = sPohledem(s.sluzba, prvni);
    const pred = await seznamUctu(s.app, pohled);
    const revize = pred.find((u) => u.id === cil.id)!.revize_uctu;
    const jiny = pred.find((u) => u.id === druhy.id)!;
    const url = `/api/uzivatele/${cil.id}`;
    const zmena = await s.app.inject({
      method: 'PUT', url, payload: { jmeno: 'Jana Nová' },
      headers: { ...sPohledem(s.sluzba, druhy.cookie), 'x-hugo-ucet': revize },
    });
    expect(zmena.statusCode).toBe(200);
    const nyni = SpravovanyUcet.parse(zmena.json());
    expect(nyni).toMatchObject({ id: cil.id, jmeno: 'Jana Nová' });
    expect(nyni.revize_uctu).not.toBe(revize);
    const ulozeno = fs.readFileSync(s.soubor);
    const audit = fs.readFileSync(s.auditSoubor);
    const hash = vi.spyOn(await import('./hesla.js'), 'hashovat');
    onTestFinished(() => { hash.mockRestore(); });
    const stare = { ...pohled, 'x-hugo-ucet': revize };
    const reset = { method: 'POST', url: url + '/reset-hesla' } as const;
    for (const odpoved of [
      await s.app.inject({ method: 'PUT', url, headers: stare, payload: { jmeno: 'Zastaralá změna' } }),
      await s.app.inject({ method: 'POST', url: url + '/deaktivovat', headers: stare }),
      await s.app.inject({ method: 'POST', url: url + '/aktivovat', headers: stare }),
      await s.app.inject({ ...reset, headers: stare }),
      await s.app.inject({ ...reset, headers: pohled }),
      await s.app.inject({ ...reset, headers: { cookie: prvni, 'x-hugo-ucet': jiny.revize_uctu } }),
      await s.app.inject({ ...reset, headers: { ...pohled, 'x-hugo-ucet': [nyni.revize_uctu, revize] } }),
    ]) {
      expect(odpoved.statusCode).toBe(409);
      expect(odpoved.headers['x-hugo-obnovit-ucet']).toBeUndefined();
      expect(odpoved.json()).toEqual({ chyba: 'Účet se mezitím změnil. Před dalším pokusem zkontrolujte jeho stav.' });
    }
    expect(hash).not.toHaveBeenCalled();
    expect(ulozeno.equals(fs.readFileSync(s.soubor))).toBe(true);
    expect(audit.equals(fs.readFileSync(s.auditSoubor))).toBe(true);
    expect((await s.volat('GET', '/api/ucet/stav', cil.cookie)).json().uzivatel.id).toBe(cil.id);
    expect(await seznamUctu(s.app, pohled)).toEqual(expect.arrayContaining([jiny, nyni]));
    const uprava = await s.app.inject({
      method: 'PUT', url: `/api/uzivatele/${jiny.id}`, headers: { ...pohled, 'x-hugo-ucet': jiny.revize_uctu },
      payload: { jmeno: 'Druhý správce' },
    });
    expect(uprava.statusCode).toBe(200);
  });

  it('po deaktivaci odmítne starou revizi i se samotnou hlavičkou účtu, opakování beze změny revizi zachová', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const cil = await s.zalozitSestru(cookie);
    const ucet = (await seznamUctu(s.app, sPohledem(s.sluzba, cookie))).find((u) => u.id === cil.id)!;
    const provest = (akce: string, u: SpravovanyUcet) => s.app.inject({
      method: 'POST', url: `/api/uzivatele/${cil.id}/${akce}`, headers: { cookie, 'x-hugo-ucet': u.revize_uctu },
    });
    const vypnuty = SpravovanyUcet.parse((await provest('deaktivovat', ucet)).json());
    expect(vypnuty.aktivni).toBe(false);
    expect(vypnuty.revize_uctu).not.toBe(ucet.revize_uctu);
    expect((await s.volat('GET', '/api/ucet/stav', cil.cookie)).json().uzivatel).toBeNull();
    expect((await provest('aktivovat', ucet)).statusCode).toBe(409);
    expect((await provest('reset-hesla', ucet)).statusCode).toBe(409);
    expect((await provest('deaktivovat', vypnuty)).json()).toEqual(vypnuty);
    const zapnuty = SpravovanyUcet.parse((await provest('aktivovat', vypnuty)).json());
    expect(zapnuty.aktivni).toBe(true);
    expect(zapnuty.revize_uctu).not.toBe(vypnuty.revize_uctu);
  });

  it('deaktivovanému účtu zachová PIN a vystaví heslo až s novou revizí po aktivaci', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const cil = await s.zalozitSestru(cookie, { ...SESTRA, pin: '4821' });
    const url = `/api/uzivatele/${cil.id}`;
    await s.volat('POST', url + '/deaktivovat', cookie);
    const pohled = sPohledem(s.sluzba, cookie);
    const najit = async () => (await seznamUctu(s.app, pohled)).find((u) => u.id === cil.id)!;
    const ucet = await najit();
    expect(ucet).toMatchObject({ aktivni: false, ma_pin: true, musi_zmenit_heslo: false });
    const ulozeno = fs.readFileSync(s.soubor);
    const audit = fs.readFileSync(s.auditSoubor);
    const hesla = await import('./hesla.js');
    const vystavit = vi.spyOn(hesla, 'docasneHeslo');
    const hash = vi.spyOn(hesla, 'hashovat');
    onTestFinished(() => { vystavit.mockRestore(); hash.mockRestore(); });
    for (const spravce of [pohled, { cookie }]) {
      const headers = { ...spravce, 'x-hugo-ucet': ucet.revize_uctu };
      const r = await s.app.inject({ method: 'POST', url: url + '/reset-hesla', headers });
      expect(r.statusCode).toBe(409);
      expect(r.headers['x-hugo-obnovit-ucet']).toBeUndefined();
      expect(r.json()).toEqual({ chyba: 'Deaktivovanému účtu nelze vystavit dočasné heslo.' });
    }
    expect(vystavit.mock.calls.length).toBe(0);
    expect(hash.mock.calls.length).toBe(0);
    expect(ulozeno.equals(fs.readFileSync(s.soubor))).toBe(true);
    expect(audit.equals(fs.readFileSync(s.auditSoubor))).toBe(true);
    expect(await najit()).toEqual(ucet);

    const headers = { ...pohled, 'x-hugo-ucet': ucet.revize_uctu };
    const aktivace = await s.app.inject({ method: 'POST', url: url + '/aktivovat', headers });
    const zapnuty = SpravovanyUcet.parse(aktivace.json());
    expect(zapnuty).toMatchObject({ aktivni: true, ma_pin: true });
    expect(zapnuty.revize_uctu).not.toBe(ucet.revize_uctu);
    const reset = { method: 'POST', url: url + '/reset-hesla' } as const;
    expect((await s.app.inject({ ...reset, headers })).statusCode).toBe(409);
    const r = await s.app.inject({ ...reset, headers: { ...pohled, 'x-hugo-ucet': zapnuty.revize_uctu } });
    expect(r.statusCode).toBe(200);
    const { uzivatel } = UcetSHeslem.parse(r.json());
    expect(uzivatel).toMatchObject({ id: cil.id, aktivni: true, ma_pin: false, musi_zmenit_heslo: true });
    expect(uzivatel.revize_uctu).not.toBe(zapnuty.revize_uctu);
    expect(await najit()).toEqual(uzivatel);
    expect(vystavit.mock.calls.length).toBe(1);
    expect(hash.mock.calls.length).toBe(1);
    expect(s.zaznamy.filter((z) => z.akce === 'heslo_reset')).toHaveLength(1);
  });

  it('ani platná revize nenahradí odemčenou relaci místního správce', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const cil = await s.zalozitSestru(cookie);
    const ucet = (await seznamUctu(s.app, sPohledem(s.sluzba, cookie))).find((u) => u.id === cil.id)!;
    const reset = { method: 'POST', url: `/api/uzivatele/${cil.id}/reset-hesla` } as const;
    const revize = { 'x-hugo-ucet': ucet.revize_uctu };
    const headers = { ...revize, cookie };
    expect((await s.app.inject({ ...reset, headers: revize })).statusCode).toBe(401);
    expect((await s.app.inject({ ...reset, headers: { ...revize, cookie: cil.cookie } })).statusCode).toBe(403);
    expect((await s.app.inject({ ...reset, headers, remoteAddress: '192.0.2.9' })).statusCode).toBe(403);
    await s.volat('POST', '/api/ucet/zamknout', cookie);
    expect((await s.app.inject({ ...reset, headers })).statusCode).toBe(423);
    expect(s.zaznamy.some((z) => z.akce === 'heslo_reset')).toBe(false);
  });
});

describe('dočasné heslo a povinná změna', () => {
  it('12 jednoznačných znaků jen v odpovědi na vytvoření; do změny jen /api/ucet/*', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const r = await s.volat('POST', '/api/uzivatele', spravce, SESTRA);
    const { docasne_heslo, uzivatel } = r.json();
    expect(uzivatel).not.toHaveProperty('revize_uctu');
    expect(docasne_heslo).toHaveLength(12);
    expect([...docasne_heslo].every((z: string) => ZNAKY_HESLA.includes(z))).toBe(true);
    expect(ZNAKY_HESLA).not.toMatch(/[0O1lI]/);
    expect(uzivatel).toMatchObject({ role: 'sestra', musi_zmenit_heslo: true, aktivni: true, ma_pin: false });

    const prihlaseni = await s.prihlasit('S200', docasne_heslo);
    expect(prihlaseni.json().uzivatel.musi_zmenit_heslo).toBe(true);
    const cookie = s.cookieZ(prihlaseni);
    for (const url of ['/api/stav', '/api/udalosti', '/api/upozorneni', '/api/zarizeni/hugo-01/diagnostika']) {
      const odpoved = await s.volat('GET', url, cookie);
      expect([url, odpoved.statusCode, odpoved.json().chyba]).toEqual([url, 403, 'Nejdřív si změňte heslo.']);
    }
    expect((await s.volat('GET', '/api/ucet/stav', cookie)).statusCode).toBe(200);

    const zmen = (nove: string, stare = docasne_heslo) => s.volat('POST', '/api/ucet/zmenit-heslo', cookie, { stare, nove });
    expect((await zmen('kratke')).statusCode).toBe(400);
    expect((await zmen(docasne_heslo)).statusCode).toBe(400);
    expect((await zmen('ž'.repeat(40))).statusCode).toBe(400); // přes 72 bajtů by bcrypt uřízl
    expect((await zmen('sesterske-heslo', 'spatne-stare')).statusCode).toBe(400);
    expect((await zmen('sesterske-heslo')).json().uzivatel.musi_zmenit_heslo).toBe(false);
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    expect((await s.prihlasit('S200', docasne_heslo)).statusCode).toBe(401);

    expect(JSON.stringify(s.zaznamy)).not.toContain(docasne_heslo);
    expect(fs.readFileSync(s.soubor, 'utf8')).not.toContain(docasne_heslo);
  });

  it('změna hesla odhlásí ostatní relace téhož účtu', async () => {
    const s = await server();
    const a = await s.zalozitSpravce();
    const b = s.cookieZ(await s.prihlasit('A100', SPRAVCE.heslo));
    await s.volat('POST', '/api/ucet/zmenit-heslo', a, { stare: SPRAVCE.heslo, nove: 'uplne-nove-heslo' });
    expect([(await s.volat('GET', '/api/stav', a)).statusCode, (await s.volat('GET', '/api/stav', b)).statusCode]).toEqual([200, 401]);
  });

  it('reset hesla: nové dočasné, staré relace i PIN pryč, sebe správce neresetuje', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce, { ...SESTRA, pin: '4821' });
    const r = await s.volat('POST', `/api/uzivatele/${sestra.id}/reset-hesla`, spravce);
    const nove = r.json().docasne_heslo;
    expect(Object.keys(r.json())).toEqual(['docasne_heslo']);
    expect(nove).not.toBe(sestra.docasne);
    expect((await s.volat('GET', '/api/stav', sestra.cookie)).statusCode).toBe(401);
    expect((await s.prihlasit('S200', 'sesterske-heslo')).statusCode).toBe(401);
    expect((await s.prihlasit('S200', nove)).json().uzivatel).toMatchObject({ musi_zmenit_heslo: true, ma_pin: false });
    const ja = s.sluzba.seznam().find((u) => u.role === 'spravce')!.id;
    expect((await s.volat('POST', `/api/uzivatele/${ja}/reset-hesla`, spravce)).statusCode).toBe(409);
  });

  it('žádná odpověď neobsahuje hash; dočasné heslo je jen ve dvou odpovědích', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce, { ...SESTRA, pin: '4821' });
    await s.volat('GET', '/api/uzivatele', spravce);
    await s.volat('PUT', `/api/uzivatele/${sestra.id}`, spravce, { jmeno: 'Jana Nová' });
    await s.volat('GET', '/api/ucet/stav', sestra.cookie);
    await s.volat('POST', `/api/uzivatele/${sestra.id}/deaktivovat`, spravce);
    await s.volat('POST', `/api/uzivatele/${sestra.id}/aktivovat`, spravce);
    await s.volat('GET', '/api/zaznam-cinnosti', spravce);
    expect((await s.stahnoutZaznam(spravce)).statusCode).toBe(200);
    // V náhodné revizi se mohou čtyři číslice PINu vyskytnout i bez jeho vyzrazení.
    const vse = s.telaOdpovedi.join('\n').replace(/"revize_pohledu":"[a-f0-9-]{36}"/g, '');
    expect(vse).not.toMatch(/\$2[aby]\$|heslo_hash|pin_hash|4821/);
    expect(s.telaOdpovedi.filter((t) => t.includes(sestra.docasne))).toHaveLength(1);
  });
});

describe('sestra jen svoje oddělení', () => {
  it('snapshot, REST podle id i správa vrací jen to, co smí', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce);
    s.volani('hugo-01', 'bojím se');
    s.volani('hugo-02', 'cizí věta');

    const snimek = (await s.volat('GET', '/api/stav', cookie)).json();
    expect(snimek.zarizeni.map((d: any) => d.id)).toEqual(['hugo-01']);
    expect(snimek.upozorneni.map((u: any) => u.citace)).toEqual(['bojím se']);
    expect(Object.keys(snimek.spojeni)).toEqual(['hugo-01']);
    expect(snimek.cekajiciNaParovani).toEqual([]);
    expect(snimek.nastaveni).toMatchObject({ oddeleni: ['Dětská chirurgie'], wifi_profily: [] });
    expect(JSON.stringify(snimek)).not.toMatch(/Tomáš|hugo-02|cizí věta|tajna-sit/);
    expect((await s.volat('GET', '/api/stav', spravce)).json().zarizeni).toHaveLength(2);

    s.link.pripojene.add('hugo-02');
    for (const [method, url, payload] of [
      ['GET', '/api/zarizeni/hugo-02/diagnostika'], ['GET', '/api/zarizeni/hugo-02/rozhovory'],
      ['POST', '/api/zarizeni/hugo-02/prikaz', { prikaz: 'najit' }], ['POST', '/api/zarizeni/hugo-02/vratit'],
      ['PUT', '/api/zarizeni/hugo-02', { CHILD_NAME: 'x' }],
      ['POST', '/api/parovani', {}], ['DELETE', '/api/parovani/AA:BB:CC:DD:EE:FF'], ['POST', '/api/zarizeni/hugo-01/odparovat'],
      ['GET', '/api/uzivatele'], ['POST', '/api/uzivatele', { ...SESTRA, osobni_cislo: 'S9', role: 'spravce' }],
      ['GET', '/api/zaznam-cinnosti'],
    ] as ['GET' | 'POST' | 'PUT' | 'DELETE', string, object?][]) {
      const r = await s.volat(method, url, cookie, payload);
      expect([url, r.statusCode, r.json().chyba]).toEqual([url, 403, 'Na tuto akci nemáte oprávnění.']);
    }
    const ja = s.sluzba.seznam().find((u) => u.role === 'sestra')!.id;
    for (const akce of ['reset-hesla', 'deaktivovat', 'aktivovat']) {
      expect((await s.volat('POST', `/api/uzivatele/${ja}/${akce}`, cookie)).statusCode, akce).toBe(403);
    }
    expect((await s.volat('PUT', `/api/uzivatele/${ja}`, cookie, { role: 'spravce' })).statusCode).toBe(403);
    expect(s.link.prikazy).toEqual([]);
  });

  it('živé spojení: filtruje každé odeslání a změna oddělení se projeví hned', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce);
    const jeji = await s.sledovat(sestra.cookie);
    expect(jeji.status).toBe(200);
    expect((await jeji.dalsi())!.data.zarizeni.map((d: any) => d.id)).toEqual(['hugo-01']);

    s.volani('hugo-02', 'cizí věta');
    publishSse('rozhovor', { zarizeni: 'hugo-02' });
    s.volani('hugo-01', 'moje věta');
    const upozorneni = (await jeji.dalsi('upozorneni'))!;
    expect(upozorneni.data.upozorneni).toMatchObject({ zarizeni: 'hugo-01', citace: 'moje věta' });
    const revize = upozorneni.data.upozorneni.revize_vyreseni;
    expect(revize).toMatch(/^[a-f0-9]{64}$/);
    expect((await s.volat('GET', '/api/upozorneni', sestra.cookie)).json()).toMatchObject([{ revize_vyreseni: revize }]);
    expect((await s.volat('GET', '/api/stav', sestra.cookie)).json().upozorneni).toMatchObject([{ revize_vyreseni: revize }]);

    // eskalované cizí přivolání už vidí
    s.f2.hodiny.ted += 61_000;
    await s.f2.f2.eskalovat();
    const videne = new Set<string>();
    for (let i = 0; i < 2; i++) videne.add((await jeji.dalsi('upozorneni'))!.data.upozorneni.citace);
    expect([...videne].sort()).toEqual(['cizí věta', 'moje věta']);

    await s.volat('PUT', `/api/uzivatele/${sestra.id}`, spravce, { oddeleni: ['EKG'] });
    expect((await jeji.dalsi('snapshot'))!.data.zarizeni.map((d: any) => d.id)).toEqual(['hugo-02']);
    publishSse('rozhovor', { zarizeni: 'hugo-01' });
    publishSse('rozhovor', { zarizeni: 'hugo-02' });
    expect((await jeji.dalsi('rozhovor'))!.data).toEqual({ zarizeni: 'hugo-02' });
  });
});

describe('deaktivace a poslední správce', () => {
  it('deaktivace hned odhlásí, zavře živé spojení a zakáže přihlášení', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce);
    const druha = s.cookieZ(await s.prihlasit('S200', 'sesterske-heslo'));
    const spojeni = await s.sledovat(sestra.cookie);
    await spojeni.dalsi('snapshot');

    const r = await s.volat('POST', `/api/uzivatele/${sestra.id}/deaktivovat`, spravce);
    expect(r.json()).toMatchObject({ aktivni: false });
    expect(await spojeni.dalsi()).toBeNull();
    for (const cookie of [sestra.cookie, druha]) expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(401);
    expect((await s.prihlasit('S200', 'sesterske-heslo')).statusCode).toBe(401);
    expect((await s.sledovat(sestra.cookie)).status).toBe(401);
    expect(s.sluzba.seznam()).toHaveLength(2); // nic se nemaže

    await s.volat('POST', `/api/uzivatele/${sestra.id}/aktivovat`, spravce);
    expect((await s.prihlasit('S200', 'sesterske-heslo')).statusCode).toBe(200);
    expect((await s.volat('GET', '/api/stav', sestra.cookie)).statusCode).toBe(401);
  });

  it('posledního aktivního správce nejde deaktivovat ani degradovat', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const ja = s.sluzba.seznam()[0].id;
    for (const r of [
      await s.volat('POST', `/api/uzivatele/${ja}/deaktivovat`, spravce),
      await s.volat('PUT', `/api/uzivatele/${ja}`, spravce, { role: 'sestra', oddeleni: ['EKG'] }),
    ]) {
      expect(r.statusCode).toBe(409);
      expect(r.json().chyba).toMatch(/správce/);
    }
    const druhy = (await s.volat('POST', '/api/uzivatele', spravce, { jmeno: 'Petr Druhý', osobni_cislo: 'A2', role: 'spravce' })).json().uzivatel.id;
    await s.volat('POST', `/api/uzivatele/${druhy}/deaktivovat`, spravce);
    // deaktivovaný správce se nepočítá
    expect((await s.volat('POST', `/api/uzivatele/${ja}/deaktivovat`, spravce)).statusCode).toBe(409);
    await s.volat('POST', `/api/uzivatele/${druhy}/aktivovat`, spravce);
    expect((await s.volat('PUT', `/api/uzivatele/${ja}`, spravce, { role: 'sestra', oddeleni: ['EKG'] })).statusCode).toBe(200);
    expect((await s.volat('GET', '/api/uzivatele', spravce)).statusCode).toBe(403); // už je sestra
  });

  it('sestra bez oddělení a obsazené osobní číslo neprojdou', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    for (const udaje of [{ ...SESTRA, oddeleni: [] }, { ...SESTRA, oddeleni: ['  '] }, { ...SESTRA, pin: '12' }, { ...SESTRA, osobni_cislo: 'ž!' }]) {
      expect((await s.volat('POST', '/api/uzivatele', spravce, udaje)).statusCode).toBe(400);
    }
    expect((await s.volat('POST', '/api/uzivatele', spravce, { ...SESTRA, osobni_cislo: 'a100' })).statusCode).toBe(409);
    expect((await s.volat('PUT', '/api/uzivatele/uz-neni', spravce, { jmeno: 'Nikdo Nikde' })).statusCode).toBe(404);
  });
});

describe('zámek po 15 minutách', () => {
  it('čtení návštěv každých 15 s ani správa neprodlužují relaci, přivolání funguje i po zamčení', async () => {
    const s = await server();
    await s.app.register(navstevyRoutes, { kniha: { vse: () => [] }, oddeleniZarizeni: () => undefined });
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce);
    const spojeni = await s.sledovat(cookie);
    expect((await spojeni.dalsi('snapshot'))!.data.zamceno).toBe(false);
    for (let t = 15_000; t <= ZAMEK_MS; t += 15_000) {
      s.hodiny.ted += 15_000;
      const kod = t < ZAMEK_MS ? 200 : 423;
      expect((await s.volat('GET', '/api/navstevy?stav=ceka', cookie)).statusCode, String(t)).toBe(kod);
      expect((await s.volat('GET', '/api/uzivatele', spravce)).statusCode, String(t)).toBe(kod);
    }
    const zamceny = (await spojeni.dalsi('snapshot'))!.data;
    expect(zamceny.zamceno).toBe(true);
    expect(JSON.stringify(zamceny)).not.toContain('Ema');
    s.volani('hugo-01', 'chci maminku');
    const volani = (await spojeni.dalsi('upozorneni'))!.data.upozorneni;
    expect(volani).toMatchObject({ volat: true, citace: '', popis: '', umisteni: 'pokoj 12' });
    expect(volani).not.toHaveProperty('revize_vyreseni');
    expect((await s.volat('POST', `/api/upozorneni/${volani.id}/vyreseno`, cookie, { revize: 'a'.repeat(64) })).statusCode).toBe(423);
    const jdu = () => s.volat('POST', `/api/upozorneni/${volani.id}/jdu`, cookie);
    expect((await jdu()).statusCode).toBe(423);
    await s.volat('POST', '/api/ucet/odemknout', cookie, { heslo: 'sesterske-heslo' });
    s.hodiny.ted += ZAMEK_MS - 1;
    expect((await jdu()).statusCode).toBe(200);
    s.hodiny.ted += ZAMEK_MS - 1;
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    s.hodiny.ted++;
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(423);
  });

  it('ověří odemčení i když se po výpadku zatím zamkl jen klient', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const odemknout = (heslo: string) => s.volat('POST', '/api/ucet/odemknout', cookie, { heslo });
    s.hodiny.ted += ZAMEK_MS - 1;
    expect((await odemknout('spatne')).statusCode).toBe(400);
    s.hodiny.ted++;
    expect((await s.volat('GET', '/api/ucet/stav', cookie)).json().zamceno).toBe(true);
    expect((await odemknout(SPRAVCE.heslo)).statusCode).toBe(200);
  });

  it('aktivita zámek odkládá, zamčenou relaci už neodemkne; data 423; odemkne jen PIN nebo heslo', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce, { ...SESTRA, pin: '4821' });
    s.hodiny.ted += ZAMEK_MS - 1;
    await s.volat('POST', '/api/ucet/aktivita', cookie);
    s.hodiny.ted += ZAMEK_MS - 1;
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    s.hodiny.ted += ZAMEK_MS;
    expect((await s.volat('POST', '/api/ucet/aktivita', cookie)).statusCode).toBe(204);
    expect((await s.volat('GET', '/api/ucet/stav', cookie)).json()).toMatchObject({ zamceno: true, uzivatel: { jmeno: 'Jana Nováková' } });

    for (const [method, url, payload] of [
      ['GET', '/api/stav'], ['GET', '/api/upozorneni'], ['GET', '/api/zarizeni/hugo-01/diagnostika'],
      ['POST', '/api/zarizeni/hugo-01/vratit'], ['POST', '/api/ucet/zmenit-heslo', { stare: 'x', nove: 'dlouhe-nove-heslo' }],
      ['POST', '/api/ucet/pin', { pin: null, heslo: 'sesterske-heslo' }],
    ] as ['GET' | 'POST', string, object?][]) {
      const r = await s.volat(method, url, cookie, payload);
      expect([url, r.statusCode, r.json().chyba]).toEqual([url, 423, 'Obrazovka je zamčená.']);
    }
    const request = { headers: { cookie } } as any;
    expect(uzivatelZRelace(request)).toBeUndefined();

    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, {})).statusCode).toBe(400);
    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, { pin: '0000' })).statusCode).toBe(400);
    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, { pin: '4821' })).json().zamceno).toBe(false);
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    s.hodiny.ted += ZAMEK_MS;
    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, { heslo: 'sesterske-heslo' })).json().zamceno).toBe(false);
    expect(s.zaznamy.map((z) => z.akce)).toEqual(expect.arrayContaining(['zamceni', 'odemceni']));
  });

  it('5 špatných PINů: pauza, a PIN pak neplatí ani po ní, dokud nezadá heslo', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce, { ...SESTRA, pin: '4821' });
    s.hodiny.ted += ZAMEK_MS;
    const odemknout = async (telo: object) => (await s.volat('POST', '/api/ucet/odemknout', cookie, telo)).statusCode;
    for (let i = 0; i < 5; i++) expect(await odemknout({ pin: '0000' })).toBe(400);
    expect(await odemknout({ pin: '4821' })).toBe(429);
    expect(await odemknout({ heslo: 'sesterske-heslo' })).toBe(429);
    s.hodiny.ted += 5 * 60_000 + 1;
    expect(await odemknout({ pin: '4821' })).toBe(429);
    expect(await odemknout({ heslo: 'sesterske-heslo' })).toBe(200);
    s.hodiny.ted += ZAMEK_MS;
    expect(await odemknout({ pin: '4821' })).toBe(200);
  });

  it('„Zamknout obrazovku“ zamkne hned: data 423, živé spojení dostane zamčený pohled, odemkne PIN', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce, { ...SESTRA, pin: '4821' });
    const spojeni = await s.sledovat(cookie);
    await spojeni.dalsi('snapshot');

    const r = await s.volat('POST', '/api/ucet/zamknout', cookie);
    expect(r.json()).toMatchObject({ zamceno: true, uzivatel: { jmeno: 'Jana Nováková' } });
    const zamceny = (await spojeni.dalsi('snapshot'))!.data;
    expect([zamceny.zamceno, zamceny.zarizeni[0].CHILD_NAME]).toEqual([true, '']);
    await s.volat('POST', '/api/ucet/aktivita', cookie);
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(423);
    expect((await s.volat('POST', '/api/ucet/zamknout', cookie)).json().zamceno).toBe(true); // podruhé nic nedělá
    expect(s.zaznamy.filter((z) => z.akce === 'zamceni')).toMatchObject([{ uzivatel: { jmeno: 'Jana Nováková' }, popis: 'Obrazovka zamčena ručně' }]);
    expect((await s.volat('POST', '/api/ucet/odemknout', cookie, { pin: '4821' })).json().zamceno).toBe(false);
    expect((await s.volat('GET', '/api/stav', cookie)).statusCode).toBe(200);
    expect((await s.volat('POST', '/api/ucet/zamknout')).statusCode).toBe(401);
  });

  it('PIN jde nastavit a zrušit jen s heslem', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const pin = (telo: object) => s.volat('POST', '/api/ucet/pin', cookie, telo);
    expect((await pin({ pin: '1234', heslo: 'spatne' })).statusCode).toBe(400);
    expect((await pin({ pin: '12a4', heslo: SPRAVCE.heslo })).statusCode).toBe(400);
    expect((await pin({ pin: '1234', heslo: SPRAVCE.heslo })).json().uzivatel.ma_pin).toBe(true);
    expect((await pin({ pin: null, heslo: SPRAVCE.heslo })).json().uzivatel.ma_pin).toBe(false);
    expect(JSON.stringify(s.zaznamy)).not.toContain('1234');
  });

  it('zamčené živé spojení zvoní dál, ale bez jediného údaje o dítěti; po odemčení zase vše', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const { cookie } = await s.zalozitSestru(spravce);
    s.volani('hugo-01', 'chci maminku');
    s.f2.f2.prijmout('hugo-01', davka(udalost({ typ: 'upozorneni', uroven: 'info', popis: 'tichá poznámka', citace: 'jen poznámka', volat: false }, s.hodiny.ted + 60 * 60_000 / 12)));
    const spojeni = await s.sledovat(cookie);
    expect((await spojeni.dalsi('snapshot'))!.data.zamceno).toBe(false);

    s.hodiny.ted += ZAMEK_MS;
    s.sluzba.relace.zkontrolovat(); // to dělá časovač po 5 s: bez jakéhokoli požadavku z obrazovky
    const zamceny = (await spojeni.dalsi('snapshot'))!.data;
    expect(zamceny.zamceno).toBe(true);
    expect(zamceny.zarizeni[0]).toMatchObject({ id: 'hugo-01', umisteni: 'pokoj 12', CHILD_NAME: '', CHILD_AGE: '', PROCEDURE: '', pamet: [], poznamka: '' });
    expect(zamceny.upozorneni).toHaveLength(1);
    expect(zamceny.upozorneni[0]).toMatchObject({ popis: '', citace: '', umisteni: 'pokoj 12', uroven: 'dulezite', volat: true });
    expect(zamceny.upozorneni[0]).not.toHaveProperty('revize_vyreseni');
    expect(JSON.stringify(zamceny)).not.toMatch(/Ema|chci maminku|Rexe|jehly|poznámka/);

    s.volani('hugo-01', 'bolí to', s.hodiny.ted + 60 * 60_000);
    publishSse('rozhovor', { zarizeni: 'hugo-01' });
    const zive = (await spojeni.dalsi('upozorneni'))!;
    expect(zive.data.upozorneni).toMatchObject({ citace: '', popis: '', volat: true });
    expect(zive.data.upozorneni).not.toHaveProperty('revize_vyreseni');

    await s.volat('POST', '/api/ucet/odemknout', cookie, { heslo: 'sesterske-heslo' });
    let udalosti = await spojeni.dalsi();
    while (udalosti && !(udalosti.event === 'snapshot' && udalosti.data.zamceno === false)) {
      expect(udalosti.event).not.toBe('rozhovor'); // zamčená obrazovka o přepisu nedostala nic
      udalosti = await spojeni.dalsi();
    }
    expect(udalosti!.data.zarizeni[0].CHILD_NAME).toBe('Ema');
  });
});

describe('záznam činností', () => {
  it.each([
    ['json', 'zamčení', 423], ['csv', 'zamčení', 423],
    ['json', 'změna role', 409], ['csv', 'změna role', 409],
    ['csv', 'zamčení a odemčení', 409], ['csv', 'odhlášení', 401],
  ] as const)('před vydáním %s ověří přístup po čekání na záznam (%s)', async (format, zmena, kod) => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const p = s.sluzba.prihlaseny(tokenZCookie({ headers: { cookie } }))!;
    const druhy = zmena === 'změna role' ? await s.zalozitSestru(cookie, { ...SESTRA, role: 'spravce', oddeleni: [] }) : undefined;
    const audit = await import('../audit.js');
    const cist = audit.nacistCinnosti;
    const cteni = vi.spyOn(audit, 'nacistCinnosti').mockImplementationOnce(async (...args) => {
      const data = await cist(...args);
      if (druhy) {
        const autor = s.sluzba.seznam().find((u) => u.id === druhy.id)!;
        s.sluzba.upravit(autor, p.uzivatel.id, { role: 'sestra', oddeleni: ['EKG'] });
      } else if (zmena === 'odhlášení') s.sluzba.relace.ukoncit(p.token);
      else {
        s.sluzba.relace.zamknout(p.relace);
        if (zmena === 'zamčení a odemčení') s.sluzba.relace.odemknout(p.relace);
      }
      return data;
    });
    onTestFinished(() => { cteni.mockRestore(); });
    const r = format === 'csv' ? await s.stahnoutZaznam(cookie) : await s.volat('GET', '/api/zaznam-cinnosti', cookie);
    expect(cteni).toHaveBeenCalledOnce();
    expect(r.statusCode).toBe(kod);
    if (kod === 409) expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
    expect(r.headers['content-disposition']).toBeUndefined();
    expect(r.body).not.toMatch(/Marie|A100|Čas;Uživatel|prihlaseni/);
    expect(s.zaznamy.some((z) => z.akce === 'export_zaznamu')).toBe(false);
  });

  it('odpojení klienta zruší čtení CSV před zápisem exportu', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const revize = s.sluzba.stav(tokenZCookie({ headers: { cookie } })).revize_pohledu!;
    const adresa = await s.app.listen({ host: '127.0.0.1', port: 0 });
    const klient = new AbortController();
    const audit = await import('../audit.js');
    let zastaveno = false;
    const cteni = vi.spyOn(audit, 'nacistCinnosti').mockImplementationOnce(async (_filtr, _limit, _soubor, signal) => {
      klient.abort();
      await vi.waitFor(() => expect(signal?.aborted).toBe(true), { timeout: 2000 });
      zastaveno = true;
      return []; // I kdyby se čtení stihlo dokončit, zrušená odpověď nesmí vyvolat export.
    });
    onTestFinished(() => { cteni.mockRestore(); });
    const pozadavek = fetch(adresa + '/api/zaznam-cinnosti?format=csv', {
      headers: { cookie, 'X-Hugo-Pohled': revize }, signal: klient.signal,
    });
    await expect(pozadavek).rejects.toMatchObject({ name: 'AbortError' });
    await vi.waitFor(() => expect(zastaveno).toBe(true), { timeout: 2500 });
    expect(s.zaznamy.some((z) => z.akce === 'export_zaznamu')).toBe(false);
  });

  it('neplatný, obrácený nebo zdvojený filtr nevrátí širší seznam ani soubor', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const puvodni = fs.readFileSync(s.auditSoubor);
    for (const dotaz of [
      'od=2025-02-29', 'do=2024-04-31', 'od=2025-02-29T12:00:00Z', 'od=2026-03-01&do=2026-02-28',
      'od=2026-03-01T10:00:00Z&do=2026-03-01T10:30:00%2B01:00', 'do=2025-07-12T24:61:00Z',
      'od=', 'do=', 'uzivatel=', 'uzivatel=%20', 'uzivatel=neznamy', 'datum=2024-05-01', 'od=2024-02-29&od=2024-02-29',
      'do=2024-03-01&do=2024-04-01', 'uzivatel=A&uzivatel=B', 'format=csv&format=json', 'format=tabulka',
    ]) {
      const json = await s.volat('GET', '/api/zaznam-cinnosti?' + dotaz, cookie);
      const csv = await s.stahnoutZaznam(cookie, dotaz);
      for (const r of [json, csv]) {
        expect(r.statusCode, dotaz).toBe(400);
        expect(r.headers['content-disposition']).toBeUndefined();
        expect(r.json()).toEqual({ chyba: expect.any(String) });
      }
    }
    expect(fs.readFileSync(s.auditSoubor)).toEqual(puvodni);
  });

  it('dodrží obě hranice místního dne i přesný čas s posunem', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const radky = ['2024-02-28T23:59:59.999', '2024-02-29T00:00:00', '2024-02-29T23:59:59.999', '2024-03-01T00:00:00']
      .map((cas) => ({ cas: new Date(cas).toISOString(), akce: 'prihlaseni', uzivatel: null, popis: 'Přihlášení' }));
    fs.appendFileSync(s.auditSoubor, radky.map((z) => JSON.stringify(z)).join('\n') + '\n');
    const den = await s.volat('GET', '/api/zaznam-cinnosti?od=2024-02-29&do=2024-02-29', cookie);
    expect(den.json()).toEqual([radky[2], radky[1]]);
    const cas = radky[1].cas;
    const posun = new Date(Date.parse(cas) + 3600000).toISOString().replace('Z', '%2B01:00');
    const okamzik = await s.volat('GET', `/api/zaznam-cinnosti?od=${posun}&do=${cas}`, cookie);
    expect(okamzik.json()).toEqual([radky[1]]);
  });

  it('odmítne CSV bez aktuálního pohledu, po zamčení i při chybě zápisu', async () => {
    const s = await server();
    const cookie = await s.zalozitSpravce();
    const url = '/api/zaznam-cinnosti?format=csv';
    const puvodni = fs.readFileSync(s.auditSoubor);
    const chybi = await s.volat('GET', url, cookie);
    const stary = await s.app.inject({ url, headers: { cookie, 'X-Hugo-Pohled': 'stary' } });
    const revize = s.sluzba.stav(tokenZCookie({ headers: { cookie } })).revize_pohledu!;
    const vzdaleny = await s.app.inject({ url, headers: { cookie, 'X-Hugo-Pohled': revize }, remoteAddress: '192.0.2.9' });
    const hlavicky = await s.app.inject({ method: 'HEAD', url, headers: { cookie, 'X-Hugo-Pohled': revize } });
    for (const r of [chybi, stary]) {
      expect(r.statusCode).toBe(409);
      expect(r.headers['x-hugo-obnovit-ucet']).toBe('1');
    }
    expect(vzdaleny.statusCode).toBe(403);
    expect(hlavicky.statusCode).toBe(405);
    const zapis = vi.spyOn(s.sluzba, 'zaznamPovinny').mockImplementationOnce(() => { throw new Error('Zkušební chyba zápisu'); });
    onTestFinished(() => { zapis.mockRestore(); });
    const chyba = await s.stahnoutZaznam(cookie);
    expect(chyba.statusCode).toBe(500);
    expect(zapis).toHaveBeenCalledOnce();
    expect(fs.readFileSync(s.auditSoubor)).toEqual(puvodni);
    await s.volat('POST', '/api/ucet/zamknout', cookie);
    const zamceno = await s.stahnoutZaznam(cookie);
    expect(zamceno.statusCode).toBe(423);
    for (const r of [chybi, stary, vzdaleny, hlavicky, chyba, zamceno]) {
      expect(r.headers['content-disposition']).toBeUndefined();
      expect(r.body).not.toMatch(/Marie|A100|Zkušební chyba|Čas;Uživatel/);
    }
    expect(s.zaznamy.some((z) => z.akce === 'export_zaznamu')).toBe(false);
  });

  it('správce vidí v JSON i CSV stejný záznam bez starých údajů dítěte, sestra nemá přístup', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce);
    const uzivatel = { id: sestra.id, jmeno: '  =Zkušební sestra' };
    const cas = '2024-05-04T10:12:34.000Z';
    const stare = {
      cas, uzivatel: { ...uzivatel, dite: 'Tajné jméno' }, zarizeni: 'hugo-01', akce: 'vydat',
      popis: 'Bruno → Klárka, věk 7, echo srdíčka', dite_vek: '7', fhir_patient: 'pacient-17',
    };
    fs.appendFileSync(s.auditSoubor, JSON.stringify(stare) + '\n');
    const puvodni = fs.readFileSync(s.auditSoubor);
    const filtr = `uzivatel=${sestra.id}&do=2024-05-05`;
    const cesta = '/api/zaznam-cinnosti?' + filtr;
    const json = await s.volat('GET', cesta, spravce);
    expect(fs.readFileSync(s.auditSoubor)).toEqual(puvodni);
    const csv = await s.stahnoutZaznam(spravce, filtr);
    expect(json.json()).toEqual([{ cas, uzivatel, zarizeni: 'hugo-01', akce: 'vydat', popis: 'Medvídek vydán' }]);
    expect(csv.body).toBe('\uFEFFČas;Uživatel;Akce;Popis;Medvídek;Reakce (s)\r\n'
      + `${cas};'  =Zkušební sestra;vydat;Medvídek vydán;hugo-01;\r\n`);
    expect(csv.headers['content-disposition']).toBe('attachment; filename="zaznam-cinnosti.csv"');
    for (const odpoved of [json, csv]) expect(odpoved.headers['cache-control']).toBe('no-store');
    const poExportu = fs.readFileSync(s.auditSoubor);
    expect(poExportu.subarray(0, puvodni.length)).toEqual(puvodni);
    const zapis = JSON.parse(poExportu.subarray(puvodni.length).toString());
    expect(zapis).toEqual({
      cas: expect.any(String), uzivatel: { id: expect.any(String), jmeno: SPRAVCE.jmeno },
      akce: 'export_zaznamu', popis: 'Export záznamu činností do CSV (počet řádků 1)',
    });
    expect(JSON.stringify(zapis)).not.toContain(sestra.id);
    expect((await s.volat('GET', cesta + '&format=json', sestra.cookie)).statusCode).toBe(403);
    expect((await s.stahnoutZaznam(sestra.cookie, filtr)).statusCode).toBe(403);
  });

  it('filtr podle uživatele a data, CSV s BOM bez spustitelných vzorců', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const sestra = await s.zalozitSestru(spravce, { ...SESTRA, jmeno: '=HYPERLINK("http://x")' });
    const jeji = (await s.volat('GET', `/api/zaznam-cinnosti?uzivatel=${sestra.id}`, spravce)).json();
    expect(jeji.map((z: any) => z.akce)).toEqual(['heslo_zmeneno', 'prihlaseni']);
    expect((await s.volat('GET', '/api/zaznam-cinnosti?do=2000-01-01', spravce)).json()).toEqual([]);
    const dnes = new Date().toLocaleDateString('sv-SE');
    expect((await s.volat('GET', `/api/zaznam-cinnosti?od=${dnes}&do=${dnes}`, spravce)).json().length).toBeGreaterThan(3);
    expect((await s.volat('GET', '/api/zaznam-cinnosti?od=vcera', spravce)).statusCode).toBe(400);
    const csv = await s.stahnoutZaznam(spravce);
    expect(csv.headers['content-type']).toMatch(/text\/csv/);
    expect(csv.body.startsWith('﻿Čas;')).toBe(true);
    expect(csv.body).not.toMatch(/(^|;)"?=HYPERLINK/m);
  });
});

describe('všechny cesty aplikace', () => {
  /** projde i cesty, které někdo přidá později */
  it('bez přihlášení 401, zamčená relace 423, sestra bez jejich oddělení nedostane žádná cizí data', async () => {
    const s = await server();
    const spravce = await s.zalozitSpravce();
    const cizi = await s.zalozitSestru(spravce, { ...SESTRA, oddeleni: ['Nikde'] });
    const zamcena = await s.zalozitSestru(spravce, { ...SESTRA, osobni_cislo: 'S300' });
    s.volani('hugo-01', 'tajná věta');
    const alert = s.f2.f2.upozorneni.vse()[0].id;
    s.link.pripojene.add('hugo-01');
    const zkontrolovane = s.cesty.filter((c) => c.url.startsWith('/api/') && !c.url.startsWith('/api/ucet/') && c.url !== '/api/zapomenuta');
    expect(zkontrolovane.length).toBeGreaterThan(30);
    const adresaCesty = (url: string) => url
      .replace('/api/upozorneni/:id', `/api/upozorneni/${alert}`).replace(':id', 'hugo-01')
      .replace(':mac', 'AA:BB:CC:DD:EE:FF').replace(':soubor', 'a.bin').replace(':klic', 'NTFY_TOPIC').replace(':index', '0');
    const volat = (c: { method: string; url: string }, cookie?: string) =>
      s.volat(c.method as 'GET', adresaCesty(c.url), cookie, c.method === 'GET' ? undefined : {});

    for (const c of zkontrolovane) {
      expect((await volat(c)).statusCode, `bez přihlášení ${c.method} ${c.url}`).toBe(401);
    }
    for (const c of zkontrolovane) {
      if (c.url === '/api/udalosti') continue; // živé spojení má vlastní testy
      const r = await volat(c, cizi.cookie);
      expect([200, 403], `cizí sestra ${c.method} ${c.url}: ${r.statusCode} ${r.body}`).toContain(r.statusCode);
      if (r.statusCode === 200) expect(r.body, c.url).not.toMatch(/Ema|Tomáš|tajná věta|hugo-0|Rexe/);
    }
    s.hodiny.ted += ZAMEK_MS;
    for (const c of zkontrolovane) {
      if (c.url === '/api/udalosti') continue;
      expect((await volat(c, zamcena.cookie)).statusCode, `zamčená ${c.method} ${c.url}`).toBe(423);
    }
    expect(s.link.prikazy).toEqual([]);
    expect(s.f2.f2.upozorneni.vse()[0]).toMatchObject({ stav: 'nove', ponechat: false });
    expect(sklad.zarizeni[0]).toMatchObject({ CHILD_NAME: 'Ema' });
  }, 20_000);
});

describe('spustitUcty', () => {
  it('zapojí pojistku i cesty účtů na kořeni aplikace', async () => {
    const app = Fastify();
    apps.push(app);
    const soubor = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-ucty-')), 'uzivatele.json');
    await spustitUcty(app, new SluzbaUctu({ soubor, cost: 4, zapsat: () => {} }));
    await app.register(async (modul) => { modul.get('/api/nova-cesta', async () => ({})); });
    expect((await app.inject('/api/ucet/stav')).json()).toMatchObject({ prvniSpusteni: true });
    expect((await app.inject('/api/nova-cesta')).statusCode).toBe(401);
  });
});
