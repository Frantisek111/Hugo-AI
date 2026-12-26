/** Upozornění: sestra jen svá oddělení a eskalovaná přivolání (viz shared/ucty.ts a udalosti.ts). */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import { z } from 'zod';
import type { KnihaUpozorneni } from '../alerts/engine.js';
import { BEZ_OPRAVNENI, requireUzivatel, vidiUpozorneni, zaznamenatCinnost } from '../ucty/pristup.js';

const Ponechani = z.object({ ponechat: z.boolean() });
const Vyreseni = z.object({ poznamka: z.string().max(300).optional() }).default({});

const nenalezeno = (reply: FastifyReply) => reply.code(404).send({ chyba: 'Upozornění nebylo nalezeno.' });

export const upozorneniRoutes = (
  kniha: KnihaUpozorneni,
  /** pro starší záznamy bez pole `oddeleni` */
  oddeleniZarizeni: (id: string) => string | undefined,
): FastifyPluginAsync => async (app) => {
  app.addHook('onRequest', requireUzivatel);
  // platí pro každou cestu s :id, i budoucí
  app.addHook('onRequest', async (request, reply) => {
    const { id } = (request.params ?? {}) as { id?: string };
    if (!id) return undefined;
    const u = kniha.ziskej(id);
    if (!u) return nenalezeno(reply);
    if (!vidiUpozorneni(request.uzivatel!, u, oddeleniZarizeni(u.zarizeni))) return reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    return undefined;
  });

  app.get('/api/upozorneni', async (request) =>
    kniha.vse().filter((u) => vidiUpozorneni(request.uzivatel!, u, oddeleniZarizeni(u.zarizeni))));

  // jméno vždy z přihlášení: z těla požadavku se nebere, ať se nejde vydávat za kolegu
  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/prevzit', async (request, reply) =>
    kniha.prevzit(request.params.id, request.uzivatel!.jmeno) ?? nenalezeno(reply));

  // FÁZE 4: přivolání sestry medvídkem
  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/jdu', async (request, reply) => {
    const u = kniha.ziskej(request.params.id);
    if (!u) return nenalezeno(reply);
    if (!u.volat) return reply.code(409).send({ chyba: 'Tohle upozornění nikoho nepřivolává. Označte ho jako vyřešené.' });
    const r = kniha.jdu(u.id, request.uzivatel!.jmeno)!;
    if (!r.uz) {
      zaznamenatCinnost(request, { akce: 'jdu_tam', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
        popis: (u.domov
          ? `${u.nazev_zarizeni}: upozornění z domova převzato za ${r.reakce_s} s`
          : `${u.nazev_zarizeni}${u.umisteni ? `, ${u.umisteni}` : ''}: jde za ${r.reakce_s} s`) + (u.eskalovano_cas ? ' (po eskalaci)' : '') });
    }
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/vyreseno', async (request, reply) => {
    const telo = Vyreseni.safeParse(request.body ?? {});
    if (!telo.success) return reply.code(400).send({ chyba: 'Poznámka může mít nejvýše 300 znaků.' });
    const u = kniha.ziskej(request.params.id);
    if (!u) return nenalezeno(reply);
    const r = kniha.vyreseno(u.id, request.uzivatel!.jmeno, telo.data.poznamka)!;
    if (!r.uz) {
      zaznamenatCinnost(request, { akce: 'vyreseno', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
        popis: `${u.nazev_zarizeni}: ${u.domov ? 'upozornění z domova ' : ''}vyřešeno za ${r.reakce_s} s${telo.data.poznamka?.trim() ? ' (s poznámkou)' : ''}` });
    }
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/ponechat', async (request, reply) => {
    const telo = Ponechani.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Chybí volba, zda upozornění ponechat.' });
    return kniha.ponechat(request.params.id, telo.data.ponechat) ?? nenalezeno(reply);
  });
};
