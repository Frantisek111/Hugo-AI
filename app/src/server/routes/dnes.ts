import type { FastifyPluginAsync } from 'fastify';
import type { Dnes, DnesKarta, PasOddeleni, UlozenaUdalost, Upozorneni } from '../../shared/udalosti.js';
import { nastavZdrojeSouhrnu, odpovidaPrepisu, souhrny } from '../ai/souhrn.js';
import { produkce } from '../podminky.js';
import { getSecret } from '../secrets.js';
import { denUdalosti, statistiky } from '../statistiky.js';
import { getSnapshot, storage, StorageError } from '../storage/index.js';
import { BEZ_OPRAVNENI, requireUzivatel, uzivatelZRelace, vidiOddeleni, vidiUpozorneni } from '../ucty/pristup.js';
import { requireLocalRequest, sendApiError } from './stav.js';

export type DnesRouteOptions = {
  getUpozorneni: () => Upozorneni[];
  nactiPrepis: (id: string) => readonly UlozenaUdalost[];
  odPrevzeti?: (id: string) => number;
  rezervovano?: (id: string) => boolean;
};

/**
 * Pás pro sestru jen z jejích oddělení. Denní statistiky jsou anonymní a bez oddělení,
 * proto se počítá z přepisů zařízení, která vidí.
 */
function pasZ(prepisy: (readonly UlozenaUdalost[])[], upozorneni: Upozorneni[]): PasOddeleni {
  const udalosti = prepisy.flat();
  const pocty = { info: 0, dulezite: 0, nalehave: 0 };
  for (const u of upozorneni) pocty[u.uroven]++;
  const odezvy = udalosti.flatMap((u) => {
    if (u.typ !== 'replika' || u.kdo !== 'hugo') return [];
    const casy = [u.stt_ms, u.claude_ms, u.tts_first_ms];
    return casy.some((c) => c !== undefined) ? [casy.reduce<number>((soucet, c) => soucet + (c ?? 0), 0)] : [];
  });
  return {
    deti: prepisy.filter((p) => p.some((u) => u.typ === 'rozhovor_start')).length,
    celkovy_cas_s: udalosti.reduce((soucet, u) => soucet + (u.typ === 'rozhovor_konec' ? u.delka_s : 0), 0),
    upozorneni: pocty,
    prumerna_odezva_ms: odezvy.length ? Math.round(odezvy.reduce((a, b) => a + b, 0) / odezvy.length) : null,
  };
}

export const dnesRoutes: FastifyPluginAsync<DnesRouteOptions> = async (app, options) => {
  const odPrevzeti = (id: string) => options.odPrevzeti?.(id) ?? 0;
  const upozorneniOddeleni = () => options.getUpozorneni().filter((u) =>
    !u.domov && !options.rezervovano?.(u.zarizeni) && Date.parse(u.cas) >= odPrevzeti(u.zarizeni));
  nastavZdrojeSouhrnu(upozorneniOddeleni, (id) => {
    if (options.rezervovano?.(id)) return [];
    const od = odPrevzeti(id);
    return options.nactiPrepis(id).filter((r) => Date.parse(r.cas) >= od && Date.parse(r.prijato) >= od);
  });
  app.setErrorHandler((error, _request, reply) => sendApiError(error, reply));
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });
  app.addHook('onRequest', requireUzivatel);

  app.get('/api/dnes', async (request): Promise<Dnes> => {
    const u = request.uzivatel!;
    const den = denUdalosti();
    const snapshot = getSnapshot();
    const zarizeni = snapshot.zarizeni.filter((d) => !options.rezervovano?.(d.id) && vidiOddeleni(u, d.oddeleni));
    const generovani_dostupne = Boolean(getSecret('ANTHROPIC_API_KEY'));
    const alerts = upozorneniOddeleni().filter((alert) => denUdalosti(alert.cas) === den);
    const viditelne: Upozorneni[] = [];
    const prepisy: (readonly UlozenaUdalost[])[] = [];
    const karty = zarizeni.flatMap((device): DnesKarta[] => {
      const { id, nazev, umisteni, oddeleni, CHILD_NAME, CHILD_AGE, PROCEDURE } = device;
      const transcript = souhrny.transcript(id, den);
      prepisy.push(transcript);
      const repliky = transcript.filter((event) => event.typ === 'replika').length;
      // Chráněná výzva zůstává v seznamu upozornění. Na kartě po předání musí mít zdroj v tomto přepisu.
      const od = odPrevzeti(id);
      const upozorneni = alerts.filter((a) => a.zarizeni === id && (!a.oddeleni || a.oddeleni === oddeleni)
        && vidiUpozorneni(u, a, oddeleni) && (!od || odpovidaPrepisu(a, transcript)));
      viditelne.push(...upozorneni);
      if (!repliky && !upozorneni.length && !transcript.some((event) => event.typ === 'rozhovor_start' || event.typ === 'rozhovor_konec')) return [];
      return [{
        zarizeni: id, navsteva: snapshot.navstevy?.[id]?.id ?? null,
        nazev, umisteni, oddeleni, dite: { jmeno: CHILD_NAME, vek: CHILD_AGE, procedura: PROCEDURE },
        generovani_dostupne,
        ...souhrny.state(id, den, repliky > 0, transcript), repliky, upozorneni,
      }];
    });
    return { den, pas: u.role === 'spravce' ? statistiky.pas(den) : pasZ(prepisy, viditelne), karty };
  });

  app.post<{ Params: { id: string }; Body: { navsteva?: unknown } }>('/api/dnes/:id/pregenerovat', async (request) => {
    const { params, uzivatel } = request;
    const oddeleni = storage.requireDevice(params.id).oddeleni;
    if (!vidiOddeleni(uzivatel!, oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    const od = odPrevzeti(params.id);
    if (options.rezervovano?.(params.id)) throw new StorageError(409, 'Medvídek není k dispozici na oddělení.');
    const aktualni = () => getSnapshot().navstevy?.[params.id]?.id ?? null;
    const navsteva = aktualni();
    const cil = request.body?.navsteva;
    // Starší vývojové prostředí bez návštěv ještě posílá prázdný požadavek.
    const starsiPozadavek = cil === undefined && navsteva === null && !produkce();
    if (!starsiPozadavek && cil !== navsteva) {
      throw new StorageError(409, 'Ověřte aktuální návštěvu. Obnovte přehled.');
    }
    if (produkce() && !getSecret('ANTHROPIC_API_KEY')) {
      throw new StorageError(503, 'Automatické souhrny nejsou dostupné. Požádejte správce o kontrolu nastavení.');
    }
    const souhrn = await souhrny.refresh(params.id);
    const ted = uzivatelZRelace(request);
    if (!ted || ted.id !== uzivatel!.id || !vidiOddeleni(ted, oddeleni)) throw new StorageError(403, BEZ_OPRAVNENI);
    if (navsteva !== aktualni() || options.rezervovano?.(params.id) || od !== odPrevzeti(params.id)
      || storage.requireDevice(params.id).oddeleni !== oddeleni) {
      throw new StorageError(409, 'Medvídek byl mezitím předán. Obnovte přehled.');
    }
    return souhrn;
  });
};
