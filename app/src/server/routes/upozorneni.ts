/** Upozornění pro přihlášený personál: seznam, „Převzato", „Ponechat pro hlášení" (viz shared/udalosti.ts). */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { KnihaUpozorneni } from '../alerts/engine.js';
import { Jmeno, relacePozadavku, requireRelace } from '../relace.js';
import { zapsatCinnost } from '../audit.js';

const Prevzeti = z.object({ jmeno: Jmeno });
const Ponechani = z.object({ ponechat: z.boolean() });
const Vyreseni = z.object({ poznamka: z.string().max(300).optional() }).default({});

/**
 * TODO(#21 účty): requireRelace → requireUzivatel, `kdo` = request.uzivatel (id + jméno),
 * a kontrola oddělení: sestra jen u upozornění svého oddělení, eskalované (eskalovano_cas) smí kdokoli.
 */
const kdo = (request: Parameters<typeof relacePozadavku>[0]) => {
  const jmeno = relacePozadavku(request)?.jmeno ?? 'Neznámý';
  return { id: jmeno, jmeno };
};

const nenalezeno = (reply: FastifyReply) => reply.code(404).send({ chyba: 'Upozornění nebylo nalezeno.' });

export const upozorneniRoutes = (kniha: KnihaUpozorneni): FastifyPluginAsync => async (app) => {
  app.addHook('preHandler', requireRelace);

  app.get('/api/upozorneni', async () => kniha.vse());

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/prevzit', async (request, reply) => {
    const telo = Prevzeti.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Zadejte své jméno (nejvýše 60 znaků).' });
    return kniha.prevzit(request.params.id, telo.data.jmeno) ?? nenalezeno(reply);
  });

  // FÁZE 4: přivolání sestry medvídkem
  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/jdu', async (request, reply) => {
    const u = kniha.ziskej(request.params.id);
    if (!u) return nenalezeno(reply);
    if (!u.volat) return reply.code(409).send({ chyba: 'Tohle upozornění nikoho nepřivolává. Označte ho jako vyřešené.' });
    const uzivatel = kdo(request);
    const r = kniha.jdu(u.id, uzivatel.jmeno)!;
    if (!r.uz) {
      zapsatCinnost({ uzivatel, akce: 'jdu_tam', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
        popis: `${u.nazev_zarizeni}${u.umisteni ? `, ${u.umisteni}` : ''}: jde za ${r.reakce_s} s${u.eskalovano_cas ? ' (po eskalaci)' : ''}` });
    }
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/vyreseno', async (request, reply) => {
    const telo = Vyreseni.safeParse(request.body ?? {});
    if (!telo.success) return reply.code(400).send({ chyba: 'Poznámka může mít nejvýše 300 znaků.' });
    const u = kniha.ziskej(request.params.id);
    if (!u) return nenalezeno(reply);
    const uzivatel = kdo(request);
    const r = kniha.vyreseno(u.id, uzivatel.jmeno, telo.data.poznamka)!;
    if (!r.uz) {
      zapsatCinnost({ uzivatel, akce: 'vyreseno', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
        popis: `${u.nazev_zarizeni}: vyřešeno za ${r.reakce_s} s${telo.data.poznamka?.trim() ? ' (s poznámkou)' : ''}` });
    }
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/ponechat', async (request, reply) => {
    const telo = Ponechani.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Chybí volba, zda upozornění ponechat.' });
    return kniha.ponechat(request.params.id, telo.data.ponechat) ?? nenalezeno(reply);
  });
};
