/**
 * Hugo domů (kontrakt net/domovTypy.ts = app/src/shared/domov.ts): aktivace telefonu kódem + PIN, příště jen PIN,
 * stav zapůjčeného medvídka, nastavení, Najít, schránka upozornění a živé události přes /ws/rodic.
 * Místní oznámení (expo-notifications) při každé nové položce, dokud aplikace běží (i na pozadí). Žádné FCM.
 * Poslední stav se drží v úložišti, takže bez sítě je vidět, co bylo naposledy.
 */
import { AppState } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as SecureStore from 'expo-secure-store';
import { useSyncExternalStore } from 'react';
import { ziskat, zmenit } from '../store/store';
import { ApiChyba, bezLomitka, wsAdresa } from './api';
import { povolitOznameni } from './zive';
import type { DomovUdalost, JaRodic, NastaveniDomov, PolozkaDomov, PrihlaseniDomov, StavMedvidkaDomov, ZmenaNastaveni } from './domovTypy';

const KLIC_TOKEN = 'hugo_domov_token';

/* ------------------------------------------------------------------ živý stav (paměť) */

export interface Domov {
  /** odemčeno PINem v tomto spuštění */
  odemceno: boolean;
  nacita: boolean;
  spojeni: 'ne' | 'pripojuji' | 'ano' | 'obnovuji';
  /** undefined = zatím nevíme; null = Hugo u vás teď není */
  medvidek: StavMedvidkaDomov | null | undefined;
  nastaveni: NastaveniDomov | null;
  schranka: PolozkaDomov[];
  /** naléhavé, které ještě nikdo nezavřel (celoobrazovková karta) */
  nalehave: PolozkaDomov | null;
  /** čas posledních dat ze serveru (offline = starší) */
  aktualni: string | null;
  chyba: string | null;
}

const zacatek = (): Domov => {
  const c = ziskat().domovCache;
  return {
    odemceno: false, nacita: false, spojeni: 'ne',
    medvidek: (c?.medvidek as StavMedvidkaDomov | null | undefined) ?? undefined,
    nastaveni: (c?.nastaveni as NastaveniDomov | null) ?? null,
    schranka: (c?.schranka as PolozkaDomov[] | undefined) ?? [],
    nalehave: null, aktualni: c?.cas ?? null, chyba: null,
  };
};

let stav: Domov | null = null;
const posluchaci = new Set<() => void>();
const ted = () => (stav ??= zacatek());
function nastavit(z: Partial<Domov>, ulozitCache = false) {
  stav = { ...ted(), ...z };
  posluchaci.forEach((p) => p());
  if (ulozitCache) {
    const s = stav;
    zmenit(() => ({ domovCache: { medvidek: s.medvidek ?? null, nastaveni: s.nastaveni, schranka: s.schranka.slice(0, 50), cas: new Date().toISOString() } }));
  }
}

export function useDomov<T>(vyber: (d: Domov) => T): T {
  return useSyncExternalStore(
    (p) => { posluchaci.add(p); return () => { posluchaci.delete(p); }; },
    () => vyber(ted()),
  );
}

export const neprectene = (d: Domov) => d.schranka.filter((p) => !p.precteno).length;

/* ------------------------------------------------------------------ HTTP */

async function token(): Promise<string | null> {
  try { return await SecureStore.getItemAsync(KLIC_TOKEN); } catch { return null; }
}

async function zavolat<T>(metoda: 'GET' | 'POST' | 'PUT', cesta: string, telo?: unknown, server = ziskat().hugoDoma?.server): Promise<T> {
  if (!server) throw new ApiChyba(0, 'spojeni');
  const t = await token();
  const ctrl = new AbortController();
  const casovac = setTimeout(() => ctrl.abort(), 10000);
  let res: Response;
  try {
    res = await fetch(`${bezLomitka(server)}${cesta}`, {
      method: metoda, signal: ctrl.signal,
      headers: { accept: 'application/json', ...(telo !== undefined ? { 'content-type': 'application/json' } : {}), ...(t ? { authorization: `Bearer ${t}` } : {}) },
      body: telo !== undefined ? JSON.stringify(telo) : undefined,
    });
  } catch {
    throw new ApiChyba(0, 'Bez spojení s nemocnicí.');
  } finally {
    clearTimeout(casovac);
  }
  const data = (await res.json().catch(() => null)) as { chyba?: string } | null;
  if (!res.ok) {
    if (res.status === 401 && cesta !== '/api/rodic/prihlasit' && cesta !== '/api/rodic/aktivovat') nastavit({ odemceno: false });
    throw new ApiChyba(res.status, data?.chyba ?? `Chyba ${res.status}`);
  }
  return data as T;
}

/* ------------------------------------------------------------------ přihlášení */

/** první připojení: kód (z QR nebo ručně) + nový PIN */
export async function aktivovat(server: string, kod: string, pin: string) {
  const r = await zavolat<PrihlaseniDomov>('POST', '/api/rodic/aktivovat', { kod, pin }, server);
  await SecureStore.setItemAsync(KLIC_TOKEN, r.token);
  zmenit(() => ({ hugoDoma: { ...r.ucet, ucet: r.ucet.id, server } }));
  nastavit({ odemceno: true, chyba: null });
  void povolitOznameni();
  spustit();
}

/** stejný telefon příště: jen PIN */
export async function odemknout(pin: string) {
  const d = ziskat().hugoDoma;
  if (!d) throw new ApiChyba(401, 'Telefon není aktivovaný.');
  const r = await zavolat<PrihlaseniDomov>('POST', '/api/rodic/prihlasit', { ucet: d.ucet, pin });
  await SecureStore.setItemAsync(KLIC_TOKEN, r.token);
  nastavit({ odemceno: true, chyba: null });
  spustit();
}

/** zapomenout účet na tomto telefonu (nová aktivace u sestry) */
export async function zapomenout() {
  zastavit();
  await SecureStore.deleteItemAsync(KLIC_TOKEN).catch(() => {});
  zmenit(() => ({ hugoDoma: null, domovCache: null }));
  stav = { ...zacatek(), medvidek: undefined, nastaveni: null, schranka: [], aktualni: null };
  posluchaci.forEach((p) => p());
}

/* ------------------------------------------------------------------ data */

export async function obnovit() {
  if (!ted().odemceno) return;
  nastavit({ nacita: true });
  try {
    const [m, schranka] = await Promise.all([
      zavolat<StavMedvidkaDomov | { zapujcka: null }>('GET', '/api/rodic/medvidek'),
      zavolat<PolozkaDomov[]>('GET', '/api/rodic/upozorneni'),
    ]);
    const medvidek = m.zapujcka ? (m as StavMedvidkaDomov) : null;
    const nastaveni = medvidek ? await zavolat<NastaveniDomov>('GET', '/api/rodic/medvidek/nastaveni').catch(() => ted().nastaveni) : null;
    nastavit({ medvidek, schranka, nastaveni, nacita: false, aktualni: new Date().toISOString(), chyba: null }, true);
  } catch (e) {
    nastavit({ nacita: false, chyba: e instanceof ApiChyba ? e.message : 'Bez spojení.' });
  }
}

export async function ulozitNastaveni(z: Partial<ZmenaNastaveni>): Promise<NastaveniDomov> {
  const n = await zavolat<NastaveniDomov>('PUT', '/api/rodic/medvidek/nastaveni', z);
  nastavit({ nastaveni: n }, true);
  return n;
}

export const najit = () => zavolat<{ ok: boolean; online: boolean }>('POST', '/api/rodic/medvidek/najit');

export async function precteno(id?: string) {
  nastavit({ schranka: ted().schranka.map((p) => (!id || p.id === id ? { ...p, precteno: true } : p)) }, true);
  await zavolat('POST', '/api/rodic/upozorneni/precteno', id ? { id } : {}).catch(() => {});
}

export const zavritNalehave = () => nastavit({ nalehave: null });

/** pro rychlé zobrazení jména a počtu nepřečtených i bez schránky */
export const ja = () => zavolat<JaRodic>('GET', '/api/rodic/ja');

/* ------------------------------------------------------------------ oznámení */

function oznamit(p: PolozkaDomov) {
  if (p.nalehave) nastavit({ nalehave: p });
  // v popředí s otevřenou schránkou stačí obrazovka; jinak místní oznámení
  Notifications.scheduleNotificationAsync({
    content: { title: p.nalehave ? `Naléhavé: ${p.nadpis}` : p.nadpis, body: p.text, sound: p.nalehave ? 'default' : undefined, data: { domov: p.id } },
    trigger: null,
  }).catch(() => {});
}

/* ------------------------------------------------------------------ WebSocket */

const ODSTUPY = [1000, 2000, 5000, 10000];
let ws: WebSocket | null = null;
let pokus = 0;
let casovac: ReturnType<typeof setTimeout> | null = null;
let bezi = false;

function prijato(text: string) {
  let u: DomovUdalost | { typ: string };
  try { u = JSON.parse(text); } catch { return; }
  if (u.typ === 'stav') {
    const m = (u as Extract<DomovUdalost, { typ: 'stav' }>).medvidek;
    const skoncila = ted().medvidek && !m;
    nastavit({ medvidek: m, aktualni: new Date().toISOString(), ...(skoncila ? { nastaveni: null } : {}) }, true);
    if (m && !ted().nastaveni) void zavolat<NastaveniDomov>('GET', '/api/rodic/medvidek/nastaveni').then((n) => nastavit({ nastaveni: n }, true)).catch(() => {});
    return;
  }
  if (u.typ === 'upozorneni' || u.typ === 'souhrn' || u.typ === 'strach') {
    const p = (u as Extract<DomovUdalost, { polozka: PolozkaDomov }>).polozka;
    if (!p?.id || ted().schranka.some((x) => x.id === p.id)) return;
    nastavit({ schranka: [p, ...ted().schranka].slice(0, 100) }, true);
    oznamit(p);
  }
  // ping a neznámé typy ignorujeme
}

function naplanovat() {
  if (!bezi || casovac) return;
  const d = ODSTUPY[Math.min(pokus++, ODSTUPY.length - 1)];
  casovac = setTimeout(() => { casovac = null; void otevrit(); }, d);
}

async function otevrit() {
  const server = ziskat().hugoDoma?.server;
  const t = await token();
  if (!bezi || !server || !t || !ted().odemceno) return;
  nastavit({ spojeni: ted().aktualni ? 'obnovuji' : 'pripojuji' });
  void obnovit();
  try {
    const sock = new WebSocket(wsAdresa(server, t));
    ws = sock;
    sock.onopen = () => { pokus = 0; nastavit({ spojeni: 'ano' }); };
    sock.onmessage = (e) => prijato(String(e.data));
    sock.onclose = (e) => {
      if (ws !== sock) return;
      ws = null;
      if (e.code === 4001) { nastavit({ odemceno: false, spojeni: 'ne' }); bezi = false; return; }
      if (bezi) { nastavit({ spojeni: 'obnovuji' }); naplanovat(); }
    };
  } catch {
    naplanovat();
  }
}

export function spustit() {
  if (bezi) return;
  bezi = true;
  pokus = 0;
  void otevrit();
}

export function zastavit() {
  bezi = false;
  if (casovac) clearTimeout(casovac);
  casovac = null;
  const s = ws;
  ws = null;
  s?.close();
  nastavit({ spojeni: 'ne' });
}

AppState.addEventListener('change', (s) => {
  if (s !== 'active' || !bezi) return;
  if (!ws && !casovac) void otevrit();
  else void obnovit();
});
