/**
 * Správce vybírá konkrétní obraz a právě připojeného medvídka.
 * Brána vydá ověřené bajty jen tomuto spojení při platném předání.
 */
import { isIP } from 'node:net';
import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { PredaniFirmwaru } from '../firmware/predani.js';
import { MAX_VELIKOST, SkladFirmwaru } from '../firmware/sklad.js';
import { appendHistory } from '../history.js';
import type { Link } from '../link/index.js';
import { StorageError, validBody } from '../storage/index.js';
import { prihlasenyZPozadavku, requireSpravce, zaznamenatCinnost, zaznamenatPovinne } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

const Verze = z.object({ sha256: z.string().regex(/^[0-9a-f]{64}$/, 'Ověřte verzi souboru.') }).strict();
const Aktualizace = Verze.extend({
  soubor: z.string().min(1).max(68),
  mac: z.string().regex(/^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/, 'Ověřte adresu MAC medvídka.'),
  ota_revize: z.string().uuid('Vyberte medvídka znovu.'),
}).strict();
const VYPNUTO = 'Bezdrátové aktualizace firmwaru jsou vypnuté.';

export interface VolbyFirmware {
  slozka: string;
  predani?: PredaniFirmwaru;
  adresaProMedvidka: (id: string) => string | undefined | Promise<string | undefined>;
  portBrany: () => number;
  historie?: typeof appendHistory;
}

function overitSpravce(request: FastifyRequest): void {
  const p = prihlasenyZPozadavku(request);
  if (!p || p.relace.id !== request.relaceId || p.uzivatel.id !== request.uzivatel?.id) {
    throw new StorageError(401, 'Přihlaste se znovu.');
  }
  if (p.relace.zamceno) throw new StorageError(423, 'Obrazovka je zamčená.');
  if (p.uzivatel.role !== 'spravce' || p.uzivatel.musi_zmenit_heslo) {
    throw new StorageError(403, 'Pro správu firmwaru se přihlaste jako správce.');
  }
}

export const firmwareRoutes: FastifyPluginAsync<VolbyFirmware> = async (app, volby) => {
  const { predani } = volby;
  const sklad = new SkladFirmwaru(volby.slozka);
  const historie = volby.historie ?? appendHistory;

  app.setErrorHandler((error, _request, reply) => {
    if ((error as { statusCode?: number }).statusCode === 413) return void reply.code(413).send({ chyba: 'Soubor je větší než 3 MB.' });
    return sendApiError(error, reply);
  });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireSpravce);
  // Zkontrolovat oprávnění před přijetím souboru i po dočtení pomalého požadavku.
  app.addHook('onRequest', async (request) => {
    if (!predani && !['GET', 'HEAD'].includes(request.method)) throw new StorageError(403, VYPNUTO);
  });
  app.addHook('preHandler', async (request) => overitSpravce(request));
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: MAX_VELIKOST }, (_request, body, done) => done(null, body));

  const seznam = () => predani ? sklad.seznam() : [];
  app.get('/api/firmware', async () => seznam());
  app.get('/api/firmware/prehled', async () => ({ povoleno: !!predani, soubory: seznam() }));

  app.post('/api/firmware', { bodyLimit: MAX_VELIKOST }, async (request, reply) => {
    zaznamenatPovinne(request, { akce: 'nastaveni_zmeneno', popis: 'Požadavek na uložení firmwaru' });
    const obraz = sklad.nahrat(request.headers['x-nazev-souboru'], request.body);
    historie([{ zarizeni: 'nastaveni', pole: 'firmware', stara: '', nova: `Uložen obraz ${obraz.sha256}` }]);
    return reply.code(201).send(obraz);
  });

  app.delete<{ Params: { soubor: string } }>('/api/firmware/:soubor', async (request) => {
    const { soubor } = request.params;
    const { sha256 } = validBody(Verze, request.body);
    if (predani?.pouziva(soubor)) throw new StorageError(409, 'Probíhá aktualizace. Počkejte na nové připojení medvídka.');
    zaznamenatPovinne(request, { akce: 'nastaveni_zmeneno', popis: 'Požadavek na odstranění firmwaru' });
    sklad.smazat(soubor, sha256);
    historie([{ zarizeni: 'nastaveni', pole: 'firmware', stara: sha256, nova: 'Obraz odstraněn' }]);
    return { ok: true };
  });

  app.post<{ Params: { id: string } }>('/api/zarizeni/:id/ota', async (request) => {
    if (!predani) throw new StorageError(403, VYPNUTO);
    const { id } = request.params;
    const cil = validBody(Aktualizace, request.body);
    predani.overit(id, cil);
    const adresa = await volby.adresaProMedvidka(id);
    overitSpravce(request);
    if (!adresa || !isIP(adresa)) throw new StorageError(409, 'Nepodařilo se zjistit adresu tohoto počítače v síti medvídka.');
    const { soubor } = sklad.overit(cil.soubor, cil.sha256);
    const host = isIP(adresa) === 6 ? `[${adresa}]` : adresa;
    const url = `http://${host}:${volby.portBrany()}/ota/${soubor.soubor}`;
    zaznamenatPovinne(request, { akce: 'ota', zarizeni: id, popis: `Požadavek na aktualizaci firmwaru ${soubor.sha256}` });
    // Po asynchronním určení adresy znovu ověříme i totožnost a stav zařízení přímo při odeslání.
    const vysledek = await predani.spustit(id, cil, soubor, url);
    if (vysledek.ok) historie([{ zarizeni: id, pole: 'firmware', stara: '', nova: `Přijat příkaz pro obraz ${soubor.sha256}` }]);
    zaznamenatCinnost(request, { akce: 'ota', zarizeni: id, popis: vysledek.ok
      ? 'Medvídek přijal příkaz k aktualizaci' : 'Medvídek příkaz k aktualizaci nepotvrdil' });
    return vysledek;
  });
};

export const otaBrana = (volby: {
  slozka: string; predani?: PredaniFirmwaru; overToken: Link['overToken'];
}): FastifyPluginAsync => async (app) => {
  const sklad = new SkladFirmwaru(volby.slozka);
  app.get<{ Params: { soubor: string } }>('/ota/:soubor', { exposeHeadRoute: false }, async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    const nedostupny = () => reply.code(404).send({ chyba: 'Aktualizace není k dispozici.' });
    if (!volby.predani) return nedostupny();
    const token = request.headers['x-hugo-token'];
    const id = typeof token === 'string' && volby.overToken(token);
    if (!id) return reply.code(401).send({ chyba: 'Neplatný token.' });
    const { soubor } = request.params;
    if (request.url !== `/ota/${soubor}`) return nedostupny();
    try {
      const verze = volby.predani.vyzvednout(id, soubor);
      if (!verze) return nedostupny();
      const { data } = sklad.overit(soubor, verze);
      // Medvídek vyžaduje Content-Length. Cestu po ověření už znovu neotevíráme.
      return reply.type('application/octet-stream').send(data);
    } catch {
      return nedostupny();
    }
  });
};
