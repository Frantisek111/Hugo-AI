/** Pomůcka pro testy místního API: dočasné YAML, falešný medvídek (Link) a skutečné účty. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Fastify from 'fastify';
import type { SpojeniZarizeni, PrikazVysledek } from '../../shared/udalosti.js';
import type { Link, PrikazBezId } from '../link/index.js';
import { NASTAVENI_VZOR } from '../paths.js';
import { YamlStorage } from '../storage/index.js';
import { testovaciUcty } from '../ucty/testovaci.js';
import { KnihaNavstev } from '../vysetreni/kniha.js';
import type { VyberPacienta } from '../iris/vyber.js';
import { navstevyRoutes } from '../vysetreni/routes.js';
import { exportRoutes } from './export.js';
import type { PredaniFirmwaru } from '../firmware/predani.js';
import { firmwareRoutes } from './firmware.js';
import { nastaveniRoutes } from './nastaveni.js';
import { zarizeniRoutes } from './zarizeni.js';

const ZARIZENI = `# Ručně psaný soubor
zarizeni:
  - id: hugo-01
    nazev: Bruno
    oddeleni: Odběry
    umisteni: pokoj 1
    poznamka: ""
    stav: offline
    aktivita: klid
    mac: 24:58:7C:AB:12:34
    firmware_verze: ""
    posledni_aktivita: ""
    wifi_profil: ""
    pamet:
      - má psa
    CHILD_NAME: Ema
    CHILD_AGE: "6"
    PROCEDURE: ekg
  - id: hugo-02
    nazev: Ťapka
    oddeleni: EKG
    umisteni: ""
    poznamka: ""
    stav: offline
    aktivita: klid
    firmware_verze: ""
    posledni_aktivita: ""
    wifi_profil: ""
    pamet: []
`;

export const START = Date.parse('2026-11-28T08:00:00.000Z');

export interface FalesnyLink extends Link {
  prikazy: [string, PrikazBezId][];
  pripojene: Set<string>;
  sparovane: Set<string>;
  zive: Map<string, Partial<SpojeniZarizeni>>;
  odpoved: PrikazVysledek;
  configy: [string, unknown][];
}

export function falesnyLink(): FalesnyLink {
  const l: FalesnyLink = {
    prikazy: [], configy: [], pripojene: new Set(), sparovane: new Set(['hugo-01']), zive: new Map(), odpoved: { ok: true, zprava: '' },
    pripravitVraceni: () => {},
    pripojeno: (id) => l.pripojene.has(id),
    spojeni: (id) => (l.sparovane.has(id) ? {
      pripojeno: l.pripojene.has(id), posledni_kontakt: null, stav: l.pripojene.has(id) ? 'klid' : null, v_rozhovoru: false, hlasitost: null, jas: null,
      ram_kb: null, uptime_s: null, rssi: null, fw: null, ip: null, ota: null, ...l.zive.get(id),
    } : undefined),
    prikaz: async (id, p) => {
      l.prikazy.push([id, p]);
      return l.pripojene.has(id) ? l.odpoved : { ok: false, zprava: 'Medvídek je odpojený.' };
    },
    posliConfig: (id, zmeny) => { l.configy.push([id, zmeny]); return l.pripojene.has(id); },
    overToken: (t) => (t === 'token-hugo-01' ? 'hugo-01' : null),
  };
  return l;
}

export async function testovaciServer(volby: { tajne?: Record<string, string>; volny?: boolean; predani?: PredaniFirmwaru; vyberPacienta?: VyberPacienta } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hugo-api-'));
  const soubory = { settings: path.join(dir, 'nastaveni.yaml'), devices: path.join(dir, 'zarizeni.yaml') };
  fs.copyFileSync(NASTAVENI_VZOR, soubory.settings);
  fs.writeFileSync(soubory.devices, ZARIZENI);
  const historie: unknown[] = [];
  const store = new YamlStorage(soubory, (z) => { historie.push(...z); });
  if (volby.volny) {
    store.patch('hugo-01', { CHILD_NAME: '', CHILD_AGE: '', pamet: [] });
    historie.length = 0;
  }
  const tajne: Record<string, string> = { ...volby.tajne };
  const hodiny = { ted: START };
  const ucty = testovaciUcty({ now: () => hodiny.ted });
  const link = falesnyLink();
  const volaniFaze2: [string, string, number][] = [];
  const faze2 = {
    noveDite: async (id: string) => { volaniFaze2.push(['noveDite', id, link.prikazy.length]); },
    smazano: async (id: string) => { volaniFaze2.push(['smazano', id, link.prikazy.length]); },
  };
  const slozkaFirmware = path.join(dir, 'firmware');

  const navstevy = new KnihaNavstev(path.join(dir, 'navstevy.jsonl'), () => hodiny.ted);

  const app = Fastify();
  await app.register(zarizeniRoutes, { store, link, faze2, navstevy, vyberPacienta: volby.vyberPacienta });
  await app.register(navstevyRoutes, { kniha: navstevy, oddeleniZarizeni: (id) => store.getDevice(id)?.oddeleni, now: () => hodiny.ted });
  await app.register(nastaveniRoutes, { store });
  await app.register(exportRoutes, { store });
  await app.register(firmwareRoutes, {
    predani: volby.predani, slozka: slozkaFirmware, adresaProMedvidka: async () => '192.168.1.50', portBrany: () => 3001,
    historie: (z) => { historie.push(...z); },
  });

  // sestra má obě oddělení z testovacího yaml; spravce všechno
  const spravce = ucty.hlavicky('spravce');
  const sestra = ucty.hlavicky('sestra', ['Odběry', 'EKG']);
  const zarizeni = (id = 'hugo-01') => { store.reload(); return store.getDevice(id)!; };

  return { app, dir, soubory, store, tajne, hodiny, ucty, spravce, sestra, link, navstevy, volaniFaze2, historie, slozkaFirmware, zarizeni };
}

export type TestovaciServer = Awaited<ReturnType<typeof testovaciServer>>;
