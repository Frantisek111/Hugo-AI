/**
 * Složení fáze 2 nad rozhraním Jadro (bez přímé závislosti na úložišti, proto jde celé testovat).
 * Se skutečným jádrem ho spojuje events/start.ts.
 *
 * Úkol #7 (statistiky, souhrny, /api/dnes) se připojuje přes registrujDalsi() a volby dnesRoutes
 * (getUpozorneni, prepisy.nacti). Dny = místní čas počítače (denZ v ./soubory.js).
 * Souhrny leží v data/souhrny/YYYY-MM-DD/<id>.json (SouhrnDne), aby je retence uměla smazat.
 */
import path from 'node:path';
import type { FastifyPluginAsync } from 'fastify';
import type { Device } from '../../shared/schema.js';
import { vytvorKlasifikator, type Klasifikator } from '../ai/klasifikator.js';
import { jePrevzateNalehaveVolani, KnihaUpozorneni, type KratceNaPozadi } from '../alerts/engine.js';
import { doplnitKratce } from '../alerts/kratce.js';
import { FrontaNtfy } from '../alerts/ntfy.js';
import { Retence } from '../retence.js';
import { KnihaNavstev } from '../vysetreni/kniha.js';
import { rozhovoryRoutes } from '../routes/rozhovory.js';
import { upozorneniRoutes } from '../routes/upozorneni.js';
import { Prijem, type DalsiModuly } from './ingest.js';
import type { Jadro } from './jadro.js';
import { Prepisy } from './prepisy.js';
import { Zive } from './zive.js';

const KONTROLA_MS = 5_000;
const RETENCE_MS = 10 * 60_000;
const VE_SNAPSHOTU_MS = 24 * 3_600_000;

export function vytvorFazi2(volby: {
  dataDir: string; jadro: Jadro; klasifikator?: Klasifikator; now?: () => number; fetch?: typeof fetch;
  /** FÁZE 11: lepší krátký text upozornění na pozadí; výchozí = Claude Haiku, jen když je ANTHROPIC_API_KEY */
  kratceNaPozadi?: KratceNaPozadi;
}) {
  const { jadro, dataDir } = volby;
  const now = volby.now ?? Date.now;
  const klasifikator = volby.klasifikator ?? vytvorKlasifikator({ apiKey: () => jadro.getSecret('ANTHROPIC_API_KEY') });

  const kratceNaPozadi: KratceNaPozadi = volby.kratceNaPozadi ?? (async (u, jmeno) => {
    const klic = jadro.getSecret('ANTHROPIC_API_KEY')?.trim();
    return klic ? doplnitKratce(u, klic, { jmeno }) : null;
  });

  const zive = new Zive(path.join(dataDir, 'zive.json'), now);
  const prepisy = new Prepisy(path.join(dataDir, 'udalosti'), zive);
  const kniha = new KnihaUpozorneni(path.join(dataDir, 'upozorneni.jsonl'), now, (akce, u) => {
    // plné znění; co smí které spojení vidět, rozhodne odesílání (routes/stav.ts, ucty/pohled.ts)
    jadro.publishSse('upozorneni', { akce, upozorneni: u });
    jadro.notifyChange();
    prijem.ohlasit('statistiky upozornění', (d) => d.zaznamenejUpozorneni?.(u));
  }, kratceNaPozadi, (id) => zive.seq(id));
  const navstevy = new KnihaNavstev(path.join(dataDir, 'navstevy.jsonl'), now, () => jadro.notifyChange());
  const ntfy = new FrontaNtfy(jadro, (id) => kniha.ziskej(id), volby.fetch);
  const prijem = new Prijem({ jadro, prepisy, zive, kniha, klasifikator, now, navstevy });
  const retence = new Retence({ souhrny: path.join(dataDir, 'souhrny'), prepisy, kniha, jadro, now });

  async function eskalovat(): Promise<void> {
    // FÁZE 4: přivolání sestry eskaluje po 60 s (důležité) / 20 s (naléhavé); push jen medvídek + místnost + úroveň
    for (const u of kniha.eskalovatVolani()) ntfy.pridat(u.id);
    await ntfy.zpracovat();
  }

  function uklidit(id: string, smazano = false): void {
    prijem.ohlasit('zrušení souhrnu', (d) => d.zrusSouhrn?.(id)); // rozdělaný souhrn nesmí data zase zapsat
    // Pořadí musí přežít i opětovné použití smazaného id. Při chybě čtení
    // počítáme raději s dobíhajícím rozhovorem, předání se přesto zapíše.
    let dobiha = !smazano;
    try {
      try {
        if (!smazano) dobiha = prijem.rozhovorBezi(id);
      } finally {
        zive.noveDite(id, dobiha);
      }
    } finally {
      retence.smazatZarizeni(id); // mazat i při chybě zápisu zive.json
    }
  }

  /** obsluha cest fáze 2 pro místní API */
  const routes: FastifyPluginAsync = async (app) => {
    app.setErrorHandler((error: { statusCode?: number; code?: string; name: string }, _request, reply) => {
      const kod = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
      if (kod === 500) console.error(`API fáze 2: požadavek selhal (${error.code ?? error.name}).`);
      void reply.code(kod).send({ chyba: kod === 500 ? 'Operaci se nepodařilo dokončit.' : kod === 403 ? 'Tato funkce je dostupná pouze z místní aplikace.' : 'Požadavek má neplatný formát.' });
    });
    app.addHook('onSend', async (_request, reply) => { reply.header('Cache-Control', 'no-store'); });
    await app.register(upozorneniRoutes(kniha, (id) => jadro.getDevice(id)?.oddeleni));
    await app.register(rozhovoryRoutes({ jadro, prepisy, navstevy, zive, now }));
  };

  const sluzby = {
    prepisy,
    zive,
    upozorneni: kniha,
    navstevy,
    routes,
    prijmout: (id: string, telo: unknown) => prijem.prijmout(id, telo),
    dokoncit: async () => {
      await prijem.dokoncit();
      await kniha.dokoncit();
    },
    registrujDalsi: (dalsi: DalsiModuly) => { prijem.dalsi = dalsi; },
    /** všechna upozornění v plném znění – vydávat jen po kontrole oprávnění */
    getUpozorneni: () => kniha.vse(),
    eskalovat,
    /** retence přepisů a upozornění + anonymizace návštěv; selhání jednoho nezastaví druhé */
    smazatStare: () => {
      try {
        retence.smazatStare();
      } finally {
        navstevy.udrzba(jadro.getSettings().upozorneni.retence_hodin);
      }
    },

    /** napojení na jádro (events/hooks.ts) */
    hooks: {
      snapshot: () => {
        const od = now() - VE_SNAPSHOTU_MS;
        return {
          // Převzaté naléhavé volání zůstane stejně jako „jde“ viditelné až do vyřešení.
          upozorneni: kniha.vse()
            .filter((u) => u.stav === 'nove' || u.stav === 'jde' || jePrevzateNalehaveVolani(u)
              || Date.parse(u.vyreseno_cas ?? u.prevzato_cas ?? '') >= od),
          zive: {}, // nahrazeno snapshot.spojeni (link/spravce.ts)
          pinNastaven: false,
          navstevy: navstevy.aktivniVsechny(),
        };
      },
      overlay: (devices: Device[]) => devices, // doplní link/spravce.ts
      noveDite: async (id: string) => {
        try {
          uklidit(id);
        } finally {
          jadro.notifyChange();
          jadro.publishSse('rozhovor', { zarizeni: id });
        }
      },
      smazano: async (id: string) => {
        try {
          prijem.zrusit(id);
          uklidit(id, true);
        } finally {
          jadro.notifyChange();
        }
      },
    },

    /** časovače: eskalace po 5 s, retence hned a pak po 10 min; vrací zastavení */
    spustit(): () => void {
      const retenceBezpecne = () => {
        try { sluzby.smazatStare(); } catch { console.error('Retence: některá stará data se nepodařilo smazat.'); }
      };
      retenceBezpecne();
      const casovace = [
        setInterval(() => {
          eskalovat().catch(() => console.error('Eskalaci upozornění se nepodařilo zpracovat.'));
        }, KONTROLA_MS),
        setInterval(retenceBezpecne, RETENCE_MS),
      ];
      casovace.forEach((c) => c.unref());
      return () => casovace.forEach(clearInterval);
    },
  };
  return sluzby;
}

export type Faze2Sluzby = ReturnType<typeof vytvorFazi2>;
