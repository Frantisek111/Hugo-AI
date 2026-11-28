/**
 * Firmware pro aktualizaci medvídků přes Wi-Fi (jen správce): sklad data/firmware, POST .../ota a
 * stažení GET /ota/:soubor na bráně pro medvídky (jen s tokenem spárovaného medvídka).
 */
import { createHash, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import type { FirmwareSoubor } from '../../shared/udalosti.js';
import { appendHistory } from '../history.js';
import type { Link } from '../link/index.js';
import { StorageError, validBody, type YamlStorage } from '../storage/index.js';
import { requireSpravce, zaznamenatCinnost } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

const MAX_VELIKOST = 3 * 1024 * 1024;
/** první bajt obrazu aplikace ESP32 */
const ESP_MAGIC = 0xe9;
const PLATNY = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}\.bin$/;
const REZERVOVANE_WINDOWS = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;
const OFFLINE = 'Medvídek je offline.';

/** název od prohlížeče -> bezpečné jméno souboru ve skladu, nebo null */
function bezpecnyNazev(hlavicka: unknown): string | null {
  if (typeof hlavicka !== 'string') return null;
  let nazev: string;
  try { nazev = decodeURIComponent(hlavicka); } catch { return null; }
  if (!/\.bin$/i.test(nazev)) return null;
  const zaklad = nazev.split(/[/\\]/).pop()!.slice(0, -4)
    .normalize('NFD').replace(/\p{M}/gu, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-')
    .replace(/^[.-]+/, '').slice(0, 60).replace(/[.-]+$/, '');
  const vysledek = `${zaklad}.bin`;
  return PLATNY.test(vysledek) && !REZERVOVANE_WINDOWS.test(vysledek) ? vysledek : null;
}

function cesta(slozka: string, soubor: string): string | null {
  if (!PLATNY.test(soubor)) return null;
  const plna = path.join(slozka, soubor);
  return fs.statSync(plna, { throwIfNoEntry: false })?.isFile() ? plna : null;
}

const md5 = (data: Buffer) => createHash('md5').update(data).digest('hex');

function popis(slozka: string, soubor: string): FirmwareSoubor {
  const plna = path.join(slozka, soubor);
  const data = fs.readFileSync(plna);
  return { soubor, velikost: data.length, md5: md5(data), nahrano: fs.statSync(plna).mtime.toISOString() };
}

function seznam(slozka: string): FirmwareSoubor[] {
  const nazvy = fs.existsSync(slozka) ? fs.readdirSync(slozka).filter((n) => cesta(slozka, n)) : [];
  return nazvy.map((n) => popis(slozka, n)).sort((a, b) => b.nahrano.localeCompare(a.nahrano) || a.soubor.localeCompare(b.soubor));
}

export interface VolbyFirmware {
  store: Pick<YamlStorage, 'requireDevice'>;
  link: Pick<Link, 'pripojeno' | 'spojeni' | 'prikaz'>;
  slozka: string;
  /** adresa tohoto počítače, na které medvídek aplikaci vidí */
  adresaProMedvidka: (id: string) => string | undefined | Promise<string | undefined>;
  portBrany: () => number;
  historie?: typeof appendHistory;
}

export const firmwareRoutes: FastifyPluginAsync<VolbyFirmware> = async (app, volby) => {
  const { store, link, slozka } = volby;
  const historie = volby.historie ?? appendHistory;

  app.setErrorHandler((error, _request, reply) => {
    if ((error as { statusCode?: number }).statusCode === 413) return void reply.code(413).send({ chyba: 'Soubor je větší než 3 MB.' });
    return sendApiError(error, reply);
  });
  // obě kontroly před čtením těla
  app.addHook('onRequest', async (request) => requireLocalRequest(request));
  app.addHook('onRequest', requireSpravce);
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_VELIKOST }, (_request, body, done) => done(null, body));

  app.get('/api/firmware', async () => seznam(slozka));

  app.post('/api/firmware', { bodyLimit: MAX_VELIKOST }, async (request, reply) => {
    const soubor = bezpecnyNazev(request.headers['x-nazev-souboru']);
    if (!soubor) throw new StorageError(400, 'Vyberte soubor s příponou .bin.');
    const data = request.body;
    if (!Buffer.isBuffer(data) || !data.length) throw new StorageError(400, 'Soubor je prázdný.');
    if (data[0] !== ESP_MAGIC) throw new StorageError(400, 'Tohle není firmware pro medvídka. Nahrajte soubor .bin vytvořený v Arduino IDE.');
    fs.mkdirSync(slozka, { recursive: true });
    const docasny = path.join(slozka, `${randomUUID()}.tmp`);
    try {
      fs.writeFileSync(docasny, data, { flag: 'wx' });
      fs.renameSync(docasny, path.join(slozka, soubor));
    } finally {
      fs.rmSync(docasny, { force: true });
    }
    historie([{ zarizeni: 'nastaveni', pole: 'firmware', stara: '', nova: `Nahrán ${soubor} (${md5(data)})` }]);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Nahrán firmware ${soubor}` });
    return reply.code(201).send(popis(slozka, soubor));
  });

  app.delete<{ Params: { soubor: string } }>('/api/firmware/:soubor', async (request) => {
    const { params } = request;
    const plna = cesta(slozka, params.soubor);
    if (!plna) throw new StorageError(404, 'Soubor s firmwarem nebyl nalezen.');
    fs.rmSync(plna);
    historie([{ zarizeni: 'nastaveni', pole: 'firmware', stara: params.soubor, nova: 'Smazán' }]);
    zaznamenatCinnost(request, { akce: 'nastaveni_zmeneno', popis: `Smazán firmware ${params.soubor}` });
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/ota', async (request) => {
    const { params, body } = request;
    const { id } = params;
    store.requireDevice(id);
    const { soubor } = validBody(z.object({ soubor: z.string() }).strict(), body);
    const plna = cesta(slozka, soubor);
    if (!plna) throw new StorageError(404, 'Soubor s firmwarem nebyl nalezen.');
    if (!link.pripojeno(id)) throw new StorageError(409, OFFLINE);
    if (link.spojeni(id)?.v_rozhovoru) throw new StorageError(409, 'Medvídek právě mluví s dítětem. Aktualizujte ho po rozhovoru.');
    const adresa = await volby.adresaProMedvidka(id);
    if (!adresa) throw new StorageError(409, 'Nepodařilo se zjistit adresu tohoto počítače v síti medvídka.');
    const host = adresa.includes(':') ? `[${adresa}]` : adresa;
    const url = `http://${host}:${volby.portBrany()}/ota/${soubor}`;
    const { ok, zprava } = await link.prikaz(id, { prikaz: 'ota', url, md5: md5(fs.readFileSync(plna)) });
    if (!ok && zprava === OFFLINE) throw new StorageError(409, OFFLINE);
    zaznamenatCinnost(request, { akce: 'ota', popis: `Aktualizace firmwaru na ${soubor}: ${ok ? 'spuštěna' : 'medvídek ji nepřijal'}`, zarizeni: id });
    if (ok) historie([{ zarizeni: id, pole: 'firmware', stara: '', nova: `Spuštěna aktualizace na ${soubor}` }]);
    return { ok, zprava };
  });
};

/** GET /ota/:soubor na bráně pro medvídky. Neověřený se nedozví ani to, jaké soubory existují. */
export const otaBrana = (volby: { slozka: string; overToken: Link['overToken'] }): FastifyPluginAsync => async (app) => {
  app.get<{ Params: { soubor: string } }>('/ota/:soubor', async (request, reply) => {
    const token = request.headers['x-hugo-token'];
    if (typeof token !== 'string' || !volby.overToken(token)) return reply.code(401).send({ chyba: 'Neplatný token.' });
    const plna = cesta(volby.slozka, request.params.soubor);
    if (!plna) return reply.code(404).send({ chyba: 'Soubor nebyl nalezen.' });
    // celý buffer: medvídek potřebuje Content-Length (soubor má nejvýš 3 MB)
    return reply.type('application/octet-stream').send(fs.readFileSync(plna));
  });
};
