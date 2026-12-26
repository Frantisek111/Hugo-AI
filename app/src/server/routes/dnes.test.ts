import { rmSync } from 'node:fs';
import path from 'node:path';
import Fastify from 'fastify';
import { afterEach, expect, it, vi } from 'vitest';
import type { Navsteva } from '../../shared/vysetreni.js';
import type { SouhrnDne, UlozenaUdalost } from '../../shared/udalosti.js';
import { souhrny } from '../ai/souhrn.js';
import { testovaciZarizeni } from '../events/testovaci-jadro.js';
import * as secrets from '../secrets.js';
import { denUdalosti } from '../statistiky.js';
import { getSnapshot, storage, StorageError } from '../storage/index.js';
import { pouzitUcty } from '../ucty/pristup.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { dnesRoutes } from './dnes.js';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

async function prostredi() {
  const d = testovaciZarizeni('hugo-01');
  const cas = new Date().toISOString();
  const replika: UlozenaUdalost = {
    typ: 'replika', kdo: 'dite', text: 'Mám ráda vláčky.', uroven: 'info',
    id: '1-1', zarizeni: d.id, boot: 1, seq: 1, ts: Date.parse(cas), uptime_ms: 1000, cas, prijato: cas,
  };
  const navsteva: Navsteva = {
    id: 'puvodni', zarizeni: d.id, nazev_zarizeni: d.nazev, oddeleni: d.oddeleni, umisteni: d.umisteni,
    jazyk: 'cs', vysetreni: 'odber', dite_jmeno: d.CHILD_NAME, dite_vek: d.CHILD_AGE, zacatek: cas, konec: null,
    faze_aktualni: null, casova_osa: [], strach: { pred: null, po: null, behem: [] }, souhrn: null, anonymizovano: false,
  };
  const souhrn: SouhrnDne = {
    den: denUdalosti(), zarizeni: d.id, vygenerovano: cas, model: 'test', souhrn: 'Povídali si o vláčcích.',
    nalada: 'klidná', co_pomohlo: [], temata: [], dulezite_momenty: [],
  };
  const stav = { ...getSnapshot(), zarizeni: [d], navstevy: { [d.id]: navsteva } };
  const snapshot = vi.spyOn(storage, 'getSnapshot').mockReturnValue(stav);
  vi.spyOn(storage, 'requireDevice').mockReturnValue(d);
  const klic = vi.spyOn(secrets, 'getSecret').mockReturnValue('test');
  const obnovit = vi.spyOn(souhrny, 'refresh').mockResolvedValue(souhrn);
  const app = Fastify();
  const ucty = testovaciUcty();
  const headers = ucty.hlavicky('sestra', [d.oddeleni]);
  app.addHook('onClose', async () => {
    pouzitUcty(undefined);
    rmSync(path.dirname(ucty.soubor), { recursive: true, force: true });
  });
  await app.register(dnesRoutes, { getUpozorneni: () => [], nactiPrepis: () => [replika] });
  vi.stubEnv('NODE_ENV', 'production');
  const dnes = () => app.inject({ url: '/api/dnes', remoteAddress: '127.0.0.1', headers });
  const znovu = (payload?: object) => app.inject({ method: 'POST', url: '/api/dnes/' + d.id + '/pregenerovat', remoteAddress: '127.0.0.1', headers, payload });
  return { app, dnes, znovu, snapshot, stav, navsteva, obnovit, souhrn, klic };
}

it('stejné jméno nestačí a prázdné přiřazení musí být výslovné', async () => {
  const { app, dnes, znovu, snapshot, stav, navsteva, obnovit } = await prostredi();
  try {
    expect((await dnes()).json().karty).toMatchObject([{ navsteva: 'puvodni', dite: { jmeno: 'Ema' } }]);
    expect(snapshot).toHaveBeenCalledTimes(1);
    navsteva.id = 'dalsi';
    for (const payload of [undefined, {}, { navsteva: null }, { navsteva: 'puvodni' }, { navsteva: 42 }]) {
      expect((await znovu(payload)).statusCode).toBe(409);
    }
    expect(obnovit).not.toHaveBeenCalled();
    expect((await znovu({ navsteva: 'dalsi' })).statusCode).toBe(200);
    stav.navstevy = {};
    expect((await dnes()).json().karty).toMatchObject([{ navsteva: null }]);
    expect((await znovu()).statusCode).toBe(409);
    expect((await znovu({ navsteva: null })).statusCode).toBe(200);
    expect(obnovit).toHaveBeenCalledTimes(2);
  } finally {
    await app.close();
  }
});

it('předání během generování zadrží výsledek i beze změny času převzetí', async () => {
  const { app, znovu, navsteva, obnovit, souhrn } = await prostredi();
  try {
    let dokoncit!: (s: SouhrnDne) => void;
    obnovit.mockImplementationOnce(() => new Promise((resolve) => { dokoncit = resolve; }));
    const odpoved = znovu({ navsteva: 'puvodni' }).then((r) => r);
    await vi.waitFor(() => expect(obnovit).toHaveBeenCalledOnce());
    navsteva.id = 'dalsi';
    dokoncit(souhrn);
    const r = await odpoved;
    expect(r.statusCode).toBe(409);
    expect(r.body).not.toContain(souhrn.souhrn);
  } finally {
    await app.close();
  }
});

it('vypnutou službu odliší od neúspěšného pokusu bez vyzrazení nastavení', async () => {
  const { app, dnes, znovu, klic, obnovit } = await prostredi();
  try {
    klic.mockReturnValue('');
    const r = await dnes();
    expect(r.json().karty).toMatchObject([{ generovani_dostupne: false }]);
    expect(r.body).not.toMatch(/Anthropic|API_KEY/i);
    const cil = { navsteva: 'puvodni' };
    expect((await znovu(cil)).statusCode).toBe(503);
    expect(obnovit).not.toHaveBeenCalled();
    klic.mockReturnValue('test');
    obnovit.mockRejectedValueOnce(new StorageError(502, 'Vytvoření souhrnu se nezdařilo.'));
    expect((await znovu(cil)).statusCode).toBe(502);
    expect((await dnes()).json().karty).toMatchObject([{ generovani_dostupne: true }]);
  } finally {
    await app.close();
  }
});
