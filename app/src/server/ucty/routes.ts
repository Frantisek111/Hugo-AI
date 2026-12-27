/** /api/ucet/*, /api/uzivatele* a /api/zaznam-cinnosti (tabulka cest v shared/ucty.ts). */
import type { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { Heslo, LIMIT_ZAZNAMU, NovyUzivatel, Pin, PrihlasovaciCislo, PrvniSpravce, UpravaUzivatele } from '../../shared/ucty.js';
import { AUDIT_SOUBOR, cinnostiCsv, nacistCinnosti, type FiltrCinnosti } from '../audit.js';
import { requireLocalRequest, sendApiError } from '../routes/stav.js';
import {
  COOKIE, naPocitaciCentra, NEPRIHLASEN, odmitnoutZmenuPohledu, overitPohledExportu,
  prihlasenyZPozadavku, requireSpravce, tokenZCookie, ZAMCENO, zaznamenatPovinne,
} from './pristup.js';
import { zachytitPristup, ZmenaPohledu, type NovePrihlaseni, type Prihlaseny, type SluzbaUctu } from './sluzba.js';
import { ChybaUctu } from './uloziste.js';

// u přihlášení záměrně jen meze délky: tvar neprozradí, jestli účet existuje
const Prihlaseni = z.object({ osobni_cislo: PrihlasovaciCislo, heslo: z.string().min(1).max(200) }).strict();
const Odemceni = z.object({ pin: z.string().max(20).optional(), heslo: z.string().max(200).optional() }).strict()
  .refine((v) => (v.pin === undefined) !== (v.heslo === undefined), 'Zadejte PIN nebo heslo.');
const ZmenaHesla = z.object({ stare: z.string().min(1, 'Zadejte staré heslo.').max(200), nove: Heslo }).strict();
const NastaveniPinu = z.object({ pin: Pin.nullable(), heslo: z.string().min(1, 'Zadejte heslo.').max(200) }).strict();

/** hlášky u polí, hodnoty se nikdy nevracejí zpět */
function telo<T extends z.ZodTypeAny>(schema: T, vstup: unknown): z.output<T> {
  const v = schema.safeParse(vstup);
  if (v.success) return v.data;
  const pole = Object.fromEntries(v.error.issues.map((i) => [
    i.path.join('.'),
    i.code === 'invalid_type' || i.code === 'unrecognized_keys' || i.code === 'invalid_enum_value' ? 'Neplatná hodnota.' : i.message,
  ]));
  throw new ChybaUctu(400, pole[''] ?? Object.values(pole)[0] ?? 'Zkontrolujte zadané hodnoty.', pole);
}

function nastavitCookie(reply: FastifyReply, token: string) {
  // TLS končí na místní proxy. Host už ověřil requireLocalRequest, X-Forwarded-Proto nepoužíváme.
  const zabezpeceni = process.env.NODE_ENV === 'production' && !naPocitaciCentra(reply.request) ? '; Secure' : '';
  reply.header('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict${zabezpeceni}${token ? '' : '; Max-Age=0'}`);
}

const prihlasit = (reply: FastifyReply, p: NovePrihlaseni) => {
  nastavitCookie(reply, p.token);
  return p.stav;
};

/** přihlášený i s povinnou změnou hesla; zamčeného pustí jen tam, kde to dává smysl */
function vlastniRelace(request: FastifyRequest, volby: { iZamcena?: boolean } = {}): Prihlaseny {
  const p = prihlasenyZPozadavku(request);
  if (!p) throw new ChybaUctu(401, NEPRIHLASEN);
  if (p.relace.zamceno && !volby.iZamcena) throw new ChybaUctu(423, ZAMCENO);
  return p;
}

function sReviziUctu({ headers }: FastifyRequest): boolean {
  return headers['x-hugo-pohled'] !== undefined || headers['x-hugo-ucet'] !== undefined;
}

function revizeUctu(request: FastifyRequest): string | undefined {
  // Pouze původní klient bez obou hlaviček může změnu poslat bez revize.
  if (!sReviziUctu(request)) return undefined;
  const hodnota = request.headers['x-hugo-ucet'];
  return typeof hodnota === 'string' ? hodnota : '';
}

const Hranice = z.union([z.string().date(), z.string().max(40).datetime({ offset: true, local: true })]);
const DotazZaznamu = z.object({
  od: Hranice.optional(), do: Hranice.optional(),
  uzivatel: z.string().min(1).max(60).refine((id) => id === id.trim()).optional(),
  format: z.enum(['json', 'csv']).optional(),
}).strict();

/** Nejprve ověřit kalendářní datum. Date by jinak například 31. duben posunul do května. */
function mez(hodnota: string | undefined, konecDne: boolean): string | undefined {
  if (hodnota === undefined) return undefined;
  // Bez časového pásma znamená datum celý místní den i při přechodu na letní čas.
  const cas = new Date(hodnota.length === 10 ? hodnota + (konecDne ? 'T23:59:59.999' : 'T00:00:00.000') : hodnota);
  if (Number.isNaN(cas.getTime())) throw new ChybaUctu(400, 'Neplatné datum.');
  return cas.toISOString();
}

export const uctyRoutes = (sluzba: SluzbaUctu, volby: { auditSoubor?: string } = {}): FastifyPluginAsync => async (app) => {
  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof ZmenaPohledu) return void odmitnoutZmenuPohledu(reply, error);
    if (error instanceof ChybaUctu) return void reply.code(error.statusCode).send({ chyba: error.message, pole: error.pole });
    return sendApiError(error, reply);
  });
  app.addHook('onRequest', async (request, reply) => {
    reply.header('Cache-Control', 'no-store');
    requireLocalRequest(request);
  });

  /* ---------------------------------------------------------------- účet */

  app.get('/api/ucet/stav', async (request) => sluzba.stav(tokenZCookie(request)));

  app.post('/api/ucet/prvni-spravce', async (request, reply) => {
    if (!naPocitaciCentra(request)) throw new ChybaUctu(403, 'Prvního správce vytvořte na počítači HUGO Centra.');
    if (sluzba.uloziste.pocet() > 0) throw new ChybaUctu(409, 'První správce už existuje. Přihlaste se.');
    return prihlasit(reply, await sluzba.prvniSpravce(telo(PrvniSpravce, request.body), tokenZCookie(request)));
  });

  app.post('/api/ucet/prihlasit', async (request, reply) => {
    const { osobni_cislo, heslo } = telo(Prihlaseni, request.body);
    return prihlasit(reply, await sluzba.prihlasit(osobni_cislo, heslo, tokenZCookie(request)));
  });

  app.post('/api/ucet/zamknout', async (request) => sluzba.zamknout(vlastniRelace(request, { iZamcena: true })));

  app.post('/api/ucet/odemknout', async (request) => {
    const p = vlastniRelace(request, { iZamcena: true });
    return sluzba.odemknout(p, telo(Odemceni, request.body));
  });

  app.post('/api/ucet/aktivita', async (request, reply) => {
    sluzba.relace.aktivita(vlastniRelace(request, { iZamcena: true }).relace); // zamčenou relaci aktivita neodemkne
    return reply.code(204).send();
  });

  app.post('/api/ucet/odhlasit', async (request, reply) => {
    sluzba.odhlasit(tokenZCookie(request));
    nastavitCookie(reply, '');
    return reply.code(204).send();
  });

  app.post('/api/ucet/zmenit-heslo', async (request) => {
    const p = vlastniRelace(request);
    const { stare, nove } = telo(ZmenaHesla, request.body);
    sluzba.relace.aktivita(p.relace);
    return sluzba.zmenitHeslo(p, stare, nove);
  });

  app.post('/api/ucet/pin', async (request) => {
    const p = vlastniRelace(request);
    const { pin, heslo } = telo(NastaveniPinu, request.body);
    sluzba.relace.aktivita(p.relace);
    return sluzba.nastavitPin(p, pin, heslo);
  });

  /* ------------------------------------------------- uživatelé (správce) */

  const spravce = { onRequest: requireSpravce };
  type PodleId = { Params: { id: string } };

  app.get('/api/uzivatele', spravce, async (request) => sluzba.seznam(sReviziUctu(request)));

  app.post('/api/uzivatele', spravce, async (request) =>
    sluzba.vytvorit(vlastniRelace(request), telo(NovyUzivatel, request.body), sReviziUctu(request)));

  app.put<PodleId>('/api/uzivatele/:id', spravce, async (request) =>
    sluzba.upravit(request.uzivatel!, request.params.id, telo(UpravaUzivatele.strict(), request.body), revizeUctu(request)));

  app.post<PodleId>('/api/uzivatele/:id/reset-hesla', spravce, async (request) =>
    sluzba.resetHesla(vlastniRelace(request), request.params.id, revizeUctu(request)));

  app.post<PodleId>('/api/uzivatele/:id/deaktivovat', spravce, async (request) =>
    sluzba.deaktivovat(request.uzivatel!, request.params.id, revizeUctu(request)));

  app.post<PodleId>('/api/uzivatele/:id/aktivovat', spravce, async (request) =>
    sluzba.aktivovat(request.uzivatel!, request.params.id, revizeUctu(request)));

  /* ----------------------------------------------------- záznam činností */

  app.get<{ Querystring: Record<string, unknown> }>('/api/zaznam-cinnosti', spravce, async (request, reply) => {
    const dotaz = DotazZaznamu.safeParse(request.query);
    if (!dotaz.success) throw new ChybaUctu(400, 'Zkontrolujte období, uživatele a formát záznamu.');
    const q = dotaz.data;
    const filtr: FiltrCinnosti = { od: mez(q.od, false), do: mez(q.do, true), uzivatel: q.uzivatel };
    if (filtr.od && filtr.do && Date.parse(filtr.od) > Date.parse(filtr.do)) {
      throw new ChybaUctu(400, 'Konec období nesmí být před začátkem.');
    }
    if (q.format === 'csv' && !overitPohledExportu(request, reply)) return reply;
    if (q.uzivatel !== undefined && !sluzba.uloziste.podleId(q.uzivatel)) {
      throw new ChybaUctu(400, 'Vyberte uživatele ze seznamu.');
    }
    const overit = zachytitPristup(vlastniRelace(request));
    const rizeni = new AbortController();
    const zrusit = () => rizeni.abort();
    request.raw.once('aborted', zrusit);
    reply.raw.once('close', zrusit);
    let zaznamy;
    try {
      if (request.raw.aborted || reply.raw.destroyed) zrusit();
      zaznamy = await nacistCinnosti(filtr, LIMIT_ZAZNAMU, volby.auditSoubor ?? AUDIT_SOUBOR, rizeni.signal);
      if (request.raw.aborted || reply.raw.destroyed) zrusit();
      rizeni.signal.throwIfAborted();
    } catch (e) {
      if (!rizeni.signal.aborted) throw e;
      reply.hijack(); // Klient odešel, nic neposílat ani nezapisovat jako export.
      return;
    } finally {
      request.raw.off('aborted', zrusit);
      reply.raw.off('close', zrusit);
    }
    // Mezi bloky mohl správce odejít, zamknout obrazovku nebo přijít o oprávnění.
    overit(prihlasenyZPozadavku(request));
    if (q.format !== 'csv') return zaznamy;
    if (!overitPohledExportu(request, reply)) return reply;
    // Událost patří až do dalšího čtení. Pokud ji nelze uložit, soubor nevydáme.
    zaznamenatPovinne(request, {
      akce: 'export_zaznamu', popis: `Export záznamu činností do CSV (počet řádků ${zaznamy.length})`,
    });
    return reply.type('text/csv; charset=utf-8')
      .header('X-Content-Type-Options', 'nosniff')
      .header('Content-Disposition', 'attachment; filename="zaznam-cinnosti.csv"')
      .send(cinnostiCsv(zaznamy));
  });
};
