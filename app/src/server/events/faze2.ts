/**
 * Složení fáze 2 nad rozhraním Jadro (bez přímé závislosti na úložišti, proto jde celé testovat).
 * Se skutečným jádrem ho spojuje events/start.ts.
 *
 * Pro úkol #7 (statistiky, souhrny, /api/dnes): registerTask7(), getUpozorneni(), nactiPrepis(),
 * requireRelace z ../relace.js a denZ() z ./soubory.js (den = místní čas počítače).
 * Souhrny se ukládají do data/souhrny/YYYY-MM-DD/<id>.json (SouhrnDne), aby je retence uměla smazat.
 */
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { Upozorneni, UlozenaUdalost } from '../../shared/udalosti.js';
import { vytvorKlasifikator, type Klasifikator } from '../ai/klasifikator.js';
import { KnihaUpozorneni } from '../alerts/engine.js';
import { FrontaNtfy } from '../alerts/ntfy.js';
import { pouzitRelaci, relaceRoutes, SluzbaRelace } from '../relace.js';
import { Retence } from '../retence.js';
import { rozhovoryRoutes } from '../routes/rozhovory.js';
import { upozorneniRoutes } from '../routes/upozorneni.js';
import { Prijem, type DalsiModuly } from './ingest.js';
import type { Jadro } from './jadro.js';
import { Prepisy } from './prepisy.js';
import { Zive } from './zive.js';

const KONTROLA_MS = 5_000;
const RETENCE_MS = 10 * 60_000;
const VE_SNAPSHOTU_MS = 24 * 3_600_000;

/**
 * Co smí vidět prohlížeč bez relace (snapshot a SSE; EventSource neumí hlavičky). Se STAFF_PIN
 * se skryjí slova dítěte a popisy. Výjimka: nevyřízené naléhavé, jeho větu ukazuje pruh na každé
 * obrazovce. Plné znění dá GET /api/upozorneni s relací; klient je spojí podle id.
 */
export function bezCitlivych(u: Upozorneni, pinNastaven: boolean): Upozorneni {
  if (!pinNastaven || (u.uroven === 'nalehave' && u.stav === 'nove')) return u;
  const { duvod: _duvod, ...zbytek } = u;
  return { ...zbytek, citace: '', popis: '' };
}

export function vytvorFazi2(volby: {
  dataDir: string; jadro: Jadro; klasifikator?: Klasifikator; now?: () => number; fetch?: typeof fetch;
}) {
  const { jadro, dataDir } = volby;
  const now = volby.now ?? Date.now;
  const klasifikator = volby.klasifikator ?? vytvorKlasifikator({ apiKey: () => jadro.getSecret('ANTHROPIC_API_KEY') });

  const relace = new SluzbaRelace(() => jadro.getSecret('STAFF_PIN'), now);
  pouzitRelaci(relace);
  const prepisy = new Prepisy(path.join(dataDir, 'udalosti'));
  const zive = new Zive(path.join(dataDir, 'zive.json'), now);
  const kniha = new KnihaUpozorneni(path.join(dataDir, 'upozorneni.jsonl'), now, (akce, u) => {
    jadro.publishSse('upozorneni', { akce, upozorneni: bezCitlivych(u, relace.pinNastaven()) });
    jadro.notifyChange();
    prijem.ohlasit('statistiky upozornění', (d) => d.zaznamenejUpozorneni?.(u));
  });
  const ntfy = new FrontaNtfy(jadro, (id) => kniha.ziskej(id), volby.fetch);
  const prijem = new Prijem({ jadro, prepisy, zive, kniha, klasifikator, now });
  const retence = new Retence({ souhrny: path.join(dataDir, 'souhrny'), prepisy, kniha, jadro, now });

  async function eskalovat(): Promise<void> {
    for (const u of kniha.eskalovat(jadro.getSettings().upozorneni.eskalace_s)) ntfy.pridat(u.id);
    await ntfy.zpracovat();
  }

  let online = '';
  /** medvídek přestal posílat heartbeat -> přehled to musí ukázat */
  function zkontrolovatOffline(): void {
    const nyni = zive.online().join();
    if (nyni !== online) {
      const nekdoZmizel = online.split(',').filter(Boolean).some((id) => !zive.online().includes(id));
      online = nyni;
      if (nekdoZmizel) jadro.notifyChange();
    }
  }

  function uklidit(id: string): void {
    prijem.ohlasit('zrušení souhrnu', (d) => d.zrusSouhrn?.(id)); // rozdělaný souhrn nesmí data zase zapsat
    retence.smazatZarizeni(id);
  }

  /** obsluha cest fáze 2 pro místní API */
  const routes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error: { statusCode?: number; code?: string; name: string }, _request, reply) => {
      const kod = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
      if (kod === 500) console.error(`API fáze 2: požadavek selhal (${error.code ?? error.name}).`);
      void reply.code(kod).send({ chyba: kod === 500 ? 'Operaci se nepodařilo dokončit.' : kod === 403 ? 'Tato funkce je dostupná pouze z místní aplikace.' : 'Požadavek má neplatný formát.' });
    });
    app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
    await app.register(relaceRoutes(relace));
    await app.register(upozorneniRoutes(kniha));
    await app.register(rozhovoryRoutes({ jadro, prepisy, now }));
  };

  const sluzby = {
    prepisy,
    zive,
    upozorneni: kniha,
    relace,
    routes,
    prijmout: (id: string, telo: unknown) => prijem.prijmout(id, telo),
    dokoncit: () => prijem.dokoncit(),
    registrujDalsi: (dalsi: DalsiModuly) => { prijem.dalsi = dalsi; },
    /** všechna upozornění v plném znění – vydávat jen za requireRelace */
    getUpozorneni: () => kniha.vse(),
    eskalovat,
    zkontrolovatOffline,
    smazatStare: () => retence.smazatStare(),

    /** napojení na jádro (events/hooks.ts) */
    hooks: {
      snapshot: () => {
        const pin = relace.pinNastaven();
        const od = now() - VE_SNAPSHOTU_MS;
        return {
          upozorneni: kniha.vse()
            .filter((u) => u.stav === 'nove' || Date.parse(u.prevzato_cas ?? '') >= od)
            .map((u) => bezCitlivych(u, pin)),
          zive: zive.mapa(),
          pinNastaven: pin,
        };
      },
      overlay: (devices: Parameters<Zive['overlay']>[0]) => zive.overlay(devices),
      noveDite: async (id: string) => {
        zive.noveDite(id); // nejdřív čas, ať se opožděné události už neukládají
        try {
          uklidit(id);
        } finally {
          jadro.notifyChange();
          jadro.publishSse('rozhovor', { zarizeni: id });
        }
      },
      smazano: async (id: string) => {
        zive.zapomenout(id);
        try {
          uklidit(id);
        } finally {
          jadro.notifyChange();
        }
      },
    },

    /** časovače: eskalace a offline po 5 s, retence hned a pak po 10 min; vrací zastavení */
    spustit(): () => void {
      const retenceBezpecne = () => {
        try { retence.smazatStare(); } catch { console.error('Retence: některá stará data se nepodařilo smazat.'); }
      };
      retenceBezpecne();
      const casovace = [
        setInterval(() => {
          try { zkontrolovatOffline(); } catch { console.error('Kontrola medvídků selhala.'); }
          eskalovat().catch(() => console.error('Eskalaci upozornění se nepodařilo zpracovat.'));
        }, KONTROLA_MS),
        setInterval(retenceBezpecne, RETENCE_MS),
      ];
      casovace.forEach((c) => c.unref());
      return () => casovace.forEach(clearInterval);
    },
  };
  aktivni = sluzby;
  return sluzby;
}

export type Faze2Sluzby = ReturnType<typeof vytvorFazi2>;

let aktivni: Faze2Sluzby | undefined;
function spustena(): Faze2Sluzby {
  if (!aktivni) throw new Error('Fáze 2 ještě neběží.');
  return aktivni;
}

export const registerTask7 = (dalsi: DalsiModuly) => spustena().registrujDalsi(dalsi);
export const getUpozorneni = (): Upozorneni[] => spustena().getUpozorneni();
/** přepis zařízení s označením úrovní, čas vzestupně – vydávat jen za requireRelace */
export const nactiPrepis = (zarizeni: string): UlozenaUdalost[] => spustena().prepisy.nacti(zarizeni);
