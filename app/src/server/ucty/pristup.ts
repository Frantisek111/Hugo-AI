/**
 * Oprávnění na serveru. Všechno tady selhává „zavřeně“: bez služby účtů nebo bez platné relace se nepustí nikdo.
 * Sestra vidí jen svá oddělení (+ eskalovaná přivolání), správce všechno.
 */
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { UzivatelVerejny, ZaznamCinnosti } from '../../shared/ucty.js';
import type { Upozorneni } from '../../shared/udalosti.js';
import type { Prihlaseny, SluzbaUctu } from './sluzba.js';
import { verejny } from './uloziste.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** vyplní requireUzivatel a requireSpravce */
    uzivatel?: UzivatelVerejny;
    /** neveřejné id relace (např. pro slučování záznamů o zobrazení) */
    relaceId?: string;
  }
}

export const COOKIE = 'hugo_relace';
export const NEPRIHLASEN = 'Přihlaste se.';
export const ZAMCENO = 'Obrazovka je zamčená.';
export const NEJDRIV_HESLO = 'Nejdřív si změňte heslo.';
export const BEZ_OPRAVNENI = 'Na tuto akci nemáte oprávnění.';

let aktivni: SluzbaUctu | undefined;
export function pouzitUcty(sluzba: SluzbaUctu | undefined): void {
  aktivni = sluzba;
}
export const sluzbaUctu = () => aktivni;

export function tokenZCookie(request: Pick<FastifyRequest, 'headers'>): string | undefined {
  for (const cast of (request.headers.cookie ?? '').split(';')) {
    const i = cast.indexOf('=');
    if (i > 0 && cast.slice(0, i).trim() === COOKIE) return cast.slice(i + 1).trim() || undefined;
  }
  return undefined;
}

export const prihlasenyZPozadavku = (request: FastifyRequest): Prihlaseny | undefined =>
  aktivni?.prihlaseny(tokenZCookie(request));

/** uživatel, který právě smí k datům (přihlášený, odemčený, se změněným heslem), jinak undefined */
export function uzivatelZRelace(request: FastifyRequest): UzivatelVerejny | undefined {
  const p = prihlasenyZPozadavku(request);
  return p && !p.relace.zamceno && !p.uzivatel.musi_zmenit_heslo ? verejny(p.uzivatel) : undefined;
}

type Zamitnuti = { kod: number; chyba: string };

function overit(request: FastifyRequest): Prihlaseny | Zamitnuti {
  const p = prihlasenyZPozadavku(request);
  if (!p) return { kod: 401, chyba: NEPRIHLASEN };
  if (p.relace.zamceno) return { kod: 423, chyba: ZAMCENO };
  if (p.uzivatel.musi_zmenit_heslo) return { kod: 403, chyba: NEJDRIV_HESLO };
  return p;
}

const odmitnout = (reply: FastifyReply, kod: number, chyba: string) =>
  reply.header('Cache-Control', 'no-store').code(kod).send({ chyba });

function pustit(request: FastifyRequest, p: Prihlaseny): void {
  // Čtení běží i bez obsluhy (např. počet čekajících návštěv každých 15 s).
  // Skutečný vstup při prohlížení hlásí klient přes /api/ucet/aktivita.
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(request.method)) aktivni!.relace.aktivita(p.relace);
  request.uzivatel = verejny(p.uzivatel);
  request.relaceId = p.relace.id;
}

/** onRequest/preHandler: přihlášený uživatel (sestra i správce) */
export async function requireUzivatel(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const p = overit(request);
  if ('kod' in p) return odmitnout(reply, p.kod, p.chyba);
  pustit(request, p);
  return undefined;
}

/** Proxy zachovává Host. Samotná adresa spojení by proto pustila i telefon v síti. */
export function naPocitaciCentra(request: FastifyRequest): boolean {
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.ip)
    && /^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/i.test(request.headers.host ?? '');
}

/** onRequest/preHandler: jen správce */
export async function requireSpravce(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const p = overit(request);
  if ('kod' in p) return odmitnout(reply, p.kod, p.chyba);
  if (p.uzivatel.role !== 'spravce') return odmitnout(reply, 403, BEZ_OPRAVNENI);
  // správa jen na počítači HUGO Centra, nikdy z telefonu v síti
  if (!naPocitaciCentra(request)) return odmitnout(reply, 403, 'Správa je dostupná jen na počítači HUGO Centra.');
  pustit(request, p);
  return undefined;
}

/** cesty, které smí zavolat i nepřihlášený */
const VEREJNE = new Set(['/api/ucet/stav', '/api/ucet/prvni-spravce', '/api/ucet/prihlasit', '/api/ucet/odhlasit']);

/**
 * Pojistka na kořeni místního API: nová cesta, u které někdo zapomene na requireUzivatel, nezůstane veřejná.
 * Porovnává vzor nalezené cesty, ne text adresy (ten jde zapsat i jako /%61pi/…).
 */
export async function strazceApi(request: FastifyRequest, reply: FastifyReply): Promise<unknown> {
  const cesta = request.routeOptions.url;
  if (!cesta?.startsWith('/api/') || VEREJNE.has(cesta) || prihlasenyZPozadavku(request)) return undefined;
  return odmitnout(reply, 401, NEPRIHLASEN);
}

/* ------------------------------------------------------------- oddělení */

export function vidiOddeleni(u: Pick<UzivatelVerejny, 'role' | 'oddeleni'>, oddeleni: string | undefined): boolean {
  return u.role === 'spravce' || (!!oddeleni && u.oddeleni.includes(oddeleni));
}

/**
 * Upozornění podle oddělení v okamžiku vzniku (starší záznamy: podle zařízení teď);
 * eskalované přivolání vidí všichni.
 */
export function vidiUpozorneni(
  u: Pick<UzivatelVerejny, 'role' | 'oddeleni'>,
  upozorneni: Pick<Upozorneni, 'oddeleni' | 'eskalovano_cas' | 'domov' | 'predchozi'>,
  oddeleniZarizeni: string | undefined,
): boolean {
  // Po předání nelze podle nového umístění zjistit, kdo smí číst starou zprávu.
  const puvodni = upozorneni.oddeleni ?? (upozorneni.predchozi || upozorneni.domov ? undefined : oddeleniZarizeni);
  return !!upozorneni.eskalovano_cas || vidiOddeleni(u, puvodni);
}

/* ------------------------------------------------------- záznam činností */

type Udaje = Pick<ZaznamCinnosti, 'akce' | 'popis'> & Partial<Pick<ZaznamCinnosti, 'zarizeni' | 'reakce_s'>>;

const kdoZPozadavku = (request: FastifyRequest) =>
  (request.uzivatel ? { id: request.uzivatel.id, jmeno: request.uzivatel.jmeno } : null);

/** činnost přihlášeného; chyba zápisu práci nezastaví (jen se vypíše do konzole) */
export function zaznamenatCinnost(request: FastifyRequest, udaje: Udaje): void {
  aktivni?.zaznam({ uzivatel: kdoZPozadavku(request), ...udaje });
}

/** když záznam nejde zapsat, vyhodí chybu a data se neukážou */
export function zaznamenatPovinne(request: FastifyRequest, udaje: Udaje): void {
  if (!aktivni) throw new Error('Služba účtů neběží.');
  aktivni.zaznamPovinny({ uzivatel: kdoZPozadavku(request), ...udaje });
}
