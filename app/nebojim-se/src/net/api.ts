/** Rodičovské API HUGO Centra (PROTOCOL.md, oddíl „Rodič“). Token jen v SecureStore. */
import { cs } from '../i18n/cs';
import { jeObjekt, precistNavstevu } from '../store/obnova';
import { ulozisteTokenu } from './ulozisteTokenu';

export const pristup = ulozisteTokenu('hugo_rodic_token');

export class ApiChyba extends Error {
  constructor(
    public status: number,
    zprava: string,
  ) {
    super(zprava);
  }
}

export const bezLomitka = (u: string) => u.trim().replace(/\/+$/, '');
export const wsAdresa = (server: string, token: string) =>
  `${bezLomitka(server).replace(/^http/i, 'ws')}/ws/rodic?token=${encodeURIComponent(token)}`;

/** HTTP je jen pro místní zkušební server ve vývojovém sestavení. */
export function adresaCentra(vstup: string, vyvoj = typeof __DEV__ !== 'undefined' && __DEV__): string | null {
  const adresa = bezLomitka(vstup);
  const m = /^(https?):\/\/([a-z0-9.-]+|\[[a-f0-9:]+\])(?::(\d{1,5}))?((?:\/[\w.~-]+)*)$/i.exec(adresa);
  if (!m || (m[3] && (+m[3] < 1 || +m[3] > 65535)) || m[4].split('/').some((x) => x === '.' || x === '..')) return null;
  const host = m[2].toLowerCase();
  const ip = /^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split('.').every((s) => +s <= 255 && String(+s) === s);
  if (/^[\d.]+$/.test(host) && !ip) return null;
  // Koncová tečka je platnou součástí úplného doménového jména. Ponecháme ji i ve vazbě tokenu.
  const domena = host.replace(/\.$/, '');
  if (domena.length > 253 || (!host.startsWith('[')
    && domena.split('.').some((cast) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cast)))) return null;
  const mistni = host === 'localhost' || host === '[::1]' || host.endsWith('.local')
    || (ip && /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host));
  if (m[1].toLowerCase() !== 'https' && (!vyvoj || !mistni)) return null;
  return m[1].toLowerCase() + '://' + host + (m[3] ? ':' + m[3] : '') + m[4];
}

export async function zavolat<T>(server: string, cesta: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const cil = adresaCentra(server);
  if (!cil) throw new ApiChyba(-1, 'Zkontrolujte adresu centra. Použijte HTTPS.');
  const ctrl = new AbortController();
  const casovac = setTimeout(() => ctrl.abort(), 8000);
  const zrusit = () => ctrl.abort();
  const { token, signal, ...zbytek } = init;
  if (signal?.aborted) zrusit();
  else signal?.addEventListener('abort', zrusit);
  try {
    const res = await fetch(cil + cesta, {
      ...zbytek,
      redirect: 'error',
      signal: ctrl.signal,
      headers: {
        ...(zbytek.body !== undefined ? { 'content-type': 'application/json' } : {}),
        accept: 'application/json',
        ...(token ? { authorization: 'Bearer ' + token } : {}),
      },
    });
    if (!res.ok) {
      const obsah: unknown = await res.json().catch(() => null);
      throw new ApiChyba(res.status, jeObjekt(obsah) && typeof obsah.chyba === 'string'
        ? obsah.chyba : 'Centrum neodpovídá. Zkuste to znovu.');
    }
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiChyba) throw e;
    throw new ApiChyba(0, 'Centrum neodpovídá. Zkontrolujte připojení a zkuste to znovu.');
  } finally {
    clearTimeout(casovac);
    signal?.removeEventListener('abort', zrusit);
  }
}

export async function pripojit(server: string, kod: string, signal: AbortSignal) {
  const data = await zavolat<unknown>(server, '/api/rodic/pripojit', {
    method: 'POST',
    signal,
    body: JSON.stringify({ kod: kodProSpojeni(kod) }),
  });
  const navsteva = jeObjekt(data) && precistNavstevu(data.navsteva);
  if (navsteva && navsteva.stav === 'uzavreno') throw new ApiChyba(410, 'Návštěva už skončila.');
  if (!jeObjekt(data) || typeof data.token !== 'string' || !data.token || !navsteva) {
    throw new ApiChyba(-2, 'Neplatná odpověď centra.');
  }
  return { token: data.token, navsteva };
}

export const navsteva = (server: string, token: string, signal: AbortSignal) =>
  zavolat<unknown>(server, '/api/rodic/navsteva', { token, signal });

export const priprava = (server: string, token: string, data: { plan?: string; pripraveno?: string[] }, signal: AbortSignal) =>
  zavolat<unknown>(server, '/api/rodic/priprava', { method: 'POST', body: JSON.stringify(data), token, signal });

export const LIMIT_ZAPISU_KODU = 20;

/** I rozepsaný kód kontrolujeme před převodem na velká písmena. Např. ß by se změnilo na SS. */
export function upravitKod(vstup: string): string | null {
  if (vstup.length > LIMIT_ZAPISU_KODU) return null;
  const kod = vstup.replace(/[\s-]/g, '');
  return /^[a-zA-Z0-9]{0,6}$/.test(kod) ? kod.toUpperCase() : null;
}

/** Ověřit ještě před odpojením původní návštěvy nebo zamčením domácího účtu. */
export function kodProSpojeni(vstup: string): string {
  const kod = upravitKod(vstup);
  if (kod?.length !== 6) throw new ApiChyba(400, cs.rodic.pripojeni.chybaKod);
  return kod;
}

/** Údaje z pozvánky se před prvním spojením kontrolují pohromadě na displeji. */
export function keKontrole(adresa: string, vstup: string) {
  const url = adresaCentra(adresa);
  const kod = upravitKod(vstup);
  return url && kod?.length === 6 ? { url, kod } : null;
}

/** QR od sestřičky: {"url":"https://…","kod":"K7M4QX"}; bere i holý kód. */
/** typ 'domov' = aktivace Hugo domů (od sestry v menu Rodiče), jinak pozvánka k návštěvě */
export function precistQr(data: string, pro?: 'domov' | 'navsteva'): { url?: string; kod: string; typ?: 'domov' } | null {
  const holy = upravitKod(data);
  if (holy?.length === 6) return { kod: holy };
  try {
    const o = JSON.parse(data) as { url?: unknown; kod?: unknown; typ?: unknown };
    if (typeof o.kod !== 'string' || (o.typ !== undefined && o.typ !== 'domov')) return null;
    if (pro && (pro === 'domov') !== (o.typ === 'domov')) return null;
    const kod = upravitKod(o.kod);
    if (kod?.length !== 6) return null;
    const url = typeof o.url === 'string' ? adresaCentra(o.url) : null;
    if (o.url !== undefined && !url) return null;
    return { kod, ...(url ? { url } : {}), ...(o.typ === 'domov' ? { typ: 'domov' as const } : {}) };
  } catch {
    return null;
  }
}
