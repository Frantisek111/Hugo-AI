/** Upozornění: sestra jen svá oddělení a eskalovaná přivolání (viz shared/ucty.ts a udalosti.ts). */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { NEPREVZATE_PRIVOLANI, RevizeVyreseni, ZMENA_UPOZORNENI, type Upozorneni } from '../../shared/udalosti.js';
import { vychoziVolat, type KnihaUpozorneni } from '../alerts/engine.js';
import { revizeVyreseni, sReviziVyreseni } from '../alerts/revize.js';
import { BEZ_OPRAVNENI, requireUzivatel, uzivatelZRelace, vidiUpozorneni, zaznamenatCinnost } from '../ucty/pristup.js';

const Ponechani = z.object({ ponechat: z.boolean() });
const Vyreseni = z.object({ revize: RevizeVyreseni, poznamka: z.string().max(300).optional() }).strict();

const nenalezeno = (reply: FastifyReply) => reply.code(404).send({ chyba: 'Upozornění nebylo nalezeno.' });

const konflikt = (reply: FastifyReply, stav: Upozorneni['stav']) => reply.code(409).send({
  chyba: stav === 'vyreseno' ? 'Upozornění už bylo vyřešeno.' : 'Upozornění už bylo převzato.',
});

export const upozorneniRoutes = (
  kniha: KnihaUpozorneni,
  /** pro starší záznamy bez pole `oddeleni` */
  oddeleniZarizeni: (id: string) => string | undefined,
): FastifyPluginAsync => async (app) => {
  app.addHook('onRequest', requireUzivatel);

  const pristup = (id: string, kdo: FastifyRequest['uzivatel'], reply: FastifyReply) => {
    const u = kniha.ziskej(id);
    if (!u) return void nenalezeno(reply);
    if (!kdo || !vidiUpozorneni(kdo, u, oddeleniZarizeni(u.zarizeni))) {
      return void reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    }
    return u;
  };

  // Platí pro každou cestu s :id ještě před čtením těla.
  app.addHook('onRequest', async (request, reply) => {
    const { id } = (request.params ?? {}) as { id?: string };
    if (id && !pristup(id, request.uzivatel, reply)) return reply;
    return undefined;
  });

  // Během načítání těla se mohl změnit účet, oddělení i stav přivolání.
  // Od této kontroly po zápis není žádné čekání.
  const predZmenou = (request: FastifyRequest<{ Params: { id: string } }>, reply: FastifyReply) => {
    const ted = uzivatelZRelace(request);
    if (!ted || ted.id !== request.uzivatel?.id) return void reply.code(403).send({ chyba: BEZ_OPRAVNENI });
    request.uzivatel = ted;
    return pristup(request.params.id, ted, reply);
  };

  app.get('/api/upozorneni', async (request) =>
    kniha.vse().filter((u) => vidiUpozorneni(request.uzivatel!, u, oddeleniZarizeni(u.zarizeni))).map(sReviziVyreseni));

  // jméno vždy z přihlášení: z těla požadavku se nebere, ať se nejde vydávat za kolegu
  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/prevzit', async (request, reply) => {
    const u = predZmenou(request, reply);
    if (!u) return reply;
    if (u.stav !== 'nove') return konflikt(reply, u.stav);
    return kniha.prevzit(u.id, request.uzivatel!.jmeno) ?? nenalezeno(reply);
  });

  // FÁZE 4: přivolání sestry medvídkem
  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/jdu', async (request, reply) => {
    const u = predZmenou(request, reply);
    if (!u) return reply;
    if (!u.volat && u.stav === 'nove') return reply.code(409).send({ chyba: 'Tohle upozornění nikoho nepřivolává. Označte ho jako vyřešené.' });
    const r = kniha.jdu(u.id, request.uzivatel!.jmeno)!;
    if (r.uz) return konflikt(reply, r.u.stav);
    zaznamenatCinnost(request, { akce: 'jdu_tam', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
      popis: (u.domov
        ? `${u.nazev_zarizeni}: upozornění z domova převzato za ${r.reakce_s} s`
        : `${u.nazev_zarizeni}${u.umisteni ? `, ${u.umisteni}` : ''}: jde za ${r.reakce_s} s`) + (u.eskalovano_cas ? ' (po eskalaci)' : '') });
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/vyreseno', async (request, reply) => {
    const u = predZmenou(request, reply);
    if (!u) return reply;
    if (u.stav === 'vyreseno') return konflikt(reply, u.stav);
    const telo = Vyreseni.safeParse(request.body);
    if (!telo.success) {
      const dlouha = telo.error.issues.some((i) => i.path[0] === 'poznamka' && i.code === 'too_big');
      return reply.code(400).send({ chyba: dlouha ? 'Poznámka může mít nejvýše 300 znaků.' : 'Načtěte upozornění znovu a zkontrolujte ho.' });
    }
    // Stejné ID může mít po sloučení jiné znění nebo nově přivolávat sestru.
    if (telo.data.revize !== revizeVyreseni(u)) return reply.code(409).send({ chyba: ZMENA_UPOZORNENI });
    if (u.stav === 'nove' && vychoziVolat(u)) return reply.code(409).send({ chyba: NEPREVZATE_PRIVOLANI });
    const r = kniha.vyreseno(u.id, request.uzivatel!.jmeno, telo.data.poznamka)!;
    if (r.uz) return konflikt(reply, r.u.stav);
    zaznamenatCinnost(request, { akce: 'vyreseno', zarizeni: u.zarizeni, reakce_s: r.reakce_s,
      popis: `${u.nazev_zarizeni}: ${u.domov ? 'upozornění z domova ' : ''}vyřešeno za ${r.reakce_s} s${telo.data.poznamka?.trim() ? ' (s poznámkou)' : ''}` });
    return r.u;
  });

  app.post<{ Params: { id: string } }>('/api/upozorneni/:id/ponechat', async (request, reply) => {
    const telo = Ponechani.safeParse(request.body);
    if (!telo.success) return reply.code(400).send({ chyba: 'Chybí volba, zda upozornění ponechat.' });
    const u = predZmenou(request, reply);
    if (!u) return reply;
    return kniha.ponechat(u.id, telo.data.ponechat) ?? nenalezeno(reply);
  });
};
