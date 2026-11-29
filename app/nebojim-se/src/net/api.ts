/** Rodičovské API HUGO Centra (PROTOCOL.md, oddíl „Rodič“). Token jen v SecureStore. */
import * as SecureStore from 'expo-secure-store';
import type { Navsteva } from '../store/store';

const KLIC_TOKEN = 'hugo_rodic_token';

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

export async function token(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(KLIC_TOKEN);
  } catch {
    return null;
  }
}
export const ulozitToken = (t: string) => SecureStore.setItemAsync(KLIC_TOKEN, t);
export const smazatToken = () => SecureStore.deleteItemAsync(KLIC_TOKEN).catch(() => {});

async function zavolat<T>(server: string, cesta: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  const ctrl = new AbortController();
  const casovac = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(`${bezLomitka(server)}${cesta}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
    });
    if (!res.ok) throw new ApiChyba(res.status, `HTTP ${res.status}`);
    return (await res.json()) as T;
  } catch (e) {
    if (e instanceof ApiChyba) throw e;
    throw new ApiChyba(0, 'spojeni');
  } finally {
    clearTimeout(casovac);
  }
}

export interface Snimek {
  stav?: string;
  krok?: string | null;
  strach_pred?: number | null;
  strach_po?: number | null;
  plan?: string | null;
  pripraveno?: string[] | string;
  udalosti?: Record<string, unknown>[];
}

export const pripojit = (server: string, kod: string) =>
  zavolat<{ token: string; navsteva: Navsteva }>(server, '/api/rodic/pripojit', {
    method: 'POST',
    body: JSON.stringify({ kod: kod.toUpperCase() }),
  });

export const navsteva = (server: string, t: string) => zavolat<Snimek>(server, '/api/rodic/navsteva', { token: t });

export const priprava = (server: string, t: string, data: { plan?: string; pripraveno?: string[] }) =>
  zavolat<unknown>(server, '/api/rodic/priprava', { method: 'POST', body: JSON.stringify(data), token: t });

/** QR od sestřičky: {"url":"https://…","kod":"K7M4QX"}; bere i holý kód. */
/** typ 'domov' = aktivace Hugo domů (od sestry v menu Rodiče), jinak pozvánka k návštěvě */
export function precistQr(data: string): { url?: string; kod: string; typ?: 'domov' } | null {
  try {
    const o = JSON.parse(data) as { url?: unknown; kod?: unknown; typ?: unknown };
    if (typeof o.kod === 'string' && /^[A-Z0-9]{6}$/i.test(o.kod)) {
      return { kod: o.kod.toUpperCase(), url: typeof o.url === 'string' && /^https?:\/\//i.test(o.url) ? o.url : undefined, ...(o.typ === 'domov' ? { typ: 'domov' as const } : {}) };
    }
  } catch {
    // není JSON
  }
  const holy = data.trim();
  return /^[A-Z0-9]{6}$/i.test(holy) ? { kod: holy.toUpperCase() } : null;
}
