/**
 * Živé spojení rodiče s návštěvou: WebSocket /ws/rodic (snímek + události), opakované připojení 1, 2, 5, 10 s
 * a po každém připojení nový snímek přes GET. Ukázka bez serveru přehrává stejný scénář jako mock-server.
 * Rodič nikdy nevidí přepis rozhovoru (server ho ani neposílá).
 */
import { AppState, type AppStateStatus } from 'react-native';
import * as Notifications from 'expo-notifications';
import { useSyncExternalStore } from 'react';
import scenar from '../../mock-server/scenar.json';
import { postupy, textPlanu, type Vysetreni } from '../content/procedures';
import { cs } from '../i18n/cs';
import { ziskat, zmenit, oznacitZNemocnice, odemknoutStatecny } from '../store/store';
import * as api from './api';

export type Udalost = { typ: string; ts?: number; [k: string]: unknown };

export interface Prosba {
  text: string;
  vyrizeno: boolean;
  ts?: number;
}

export interface Zive {
  spojeni: 'ne' | 'pripojuji' | 'ano' | 'obnovuji';
  stav: string;
  krok: string | null;
  strachPred: number | null;
  strachPo: number | null;
  plan: string | null;
  pripraveno: string[];
  udalosti: Udalost[];
  max: { online: boolean; cinnost: string };
  prosby: Prosba[];
  hotovo: { text: string; ts?: number } | null;
}

const zacatek = (): Zive => ({
  spojeni: 'ne',
  stav: 'ceka',
  krok: null,
  strachPred: null,
  strachPo: null,
  plan: null,
  pripraveno: [],
  udalosti: [],
  max: { online: false, cinnost: 'ceka' },
  prosby: [],
  hotovo: null,
});

let zive = zacatek();
const posluchaci = new Set<() => void>();
const oznamit = () => posluchaci.forEach((p) => p());
function nastavit(z: Partial<Zive>) {
  zive = { ...zive, ...z };
  oznamit();
}

export function useZive<T>(vyber: (z: Zive) => T): T {
  return useSyncExternalStore(
    (p) => {
      posluchaci.add(p);
      return () => {
        posluchaci.delete(p);
      };
    },
    () => vyber(zive),
  );
}

const vysetreniNavstevy = (): Vysetreni | null => {
  const v = ziskat().navsteva?.vysetreni;
  return v === 'odber' || v === 'ekg' || v === 'uzv' ? v : null;
};

/* ------------------------------------------------------------------ události */

function pouzit(u: Udalost, zive_: Zive, tise: boolean): Zive {
  const z = { ...zive_ };
  switch (u.typ) {
    case 'krok':
      if (typeof u.krok !== 'string') return zive_;
      z.krok = u.krok;
      z.stav = u.krok === 'hotovo' ? z.stav : 'probiha';
      if (!tise) upozornit('krok', u.krok);
      break;
    case 'strach': {
      const h = Number(u.hodnota);
      if (!Number.isFinite(h)) return zive_;
      if (u.kdy === 'po') z.strachPo = h;
      else if (u.kdy === 'pred') z.strachPred = h;
      break;
    }
    case 'pruvodce': {
      if (typeof u.krok !== 'string') return zive_;
      z.pripraveno = [...new Set([...z.pripraveno, u.krok])];
      const v = vysetreniNavstevy();
      if (v) oznacitZNemocnice(v, u.krok);
      break;
    }
    case 'plan':
      if (typeof u.text === 'string') z.plan = u.text;
      break;
    case 'max':
      z.max = { online: u.online !== false, cinnost: typeof u.cinnost === 'string' ? u.cinnost : 'ceka' };
      break;
    case 'prosba': {
      if (typeof u.text !== 'string') return zive_;
      const i = z.prosby.findIndex((p) => p.text === u.text && !p.vyrizeno);
      const p = { text: u.text, vyrizeno: u.vyrizeno === true, ts: u.ts };
      z.prosby = i >= 0 ? z.prosby.map((x, j) => (j === i ? p : x)) : [...z.prosby, p];
      break;
    }
    case 'hotovo':
      z.stav = 'hotovo';
      z.krok = 'hotovo';
      z.hotovo = { text: typeof u.text === 'string' ? u.text : '', ts: u.ts };
      odemknoutStatecny();
      if (!tise) upozornit('hotovo');
      break;
    default:
      return zive_; // neznámé typy ignorujeme
  }
  z.udalosti = [...z.udalosti, u].slice(-80);
  return z;
}

function pouzitSnimek(s: api.Snimek) {
  let z: Zive = { ...zacatek(), spojeni: zive.spojeni, max: zive.max };
  for (const u of s.udalosti ?? []) if (u && typeof u.typ === 'string') z = pouzit(u as Udalost, z, true);
  const pr = Array.isArray(s.pripraveno) ? s.pripraveno : typeof s.pripraveno === 'string' ? s.pripraveno.split(',').filter(Boolean) : [];
  z.pripraveno = [...new Set([...z.pripraveno, ...pr])];
  if (s.stav) z.stav = s.stav;
  if (s.krok !== undefined) z.krok = s.krok ?? z.krok;
  if (s.strach_pred != null) z.strachPred = s.strach_pred;
  if (s.strach_po != null) z.strachPo = s.strach_po;
  if (s.plan) z.plan = s.plan;
  const v = vysetreniNavstevy();
  if (v) pr.forEach((k) => oznacitZNemocnice(v, k));
  zive = z;
  oznamit();
}

function prijato(text: string) {
  let u: Udalost;
  try {
    u = JSON.parse(text);
  } catch {
    return;
  }
  if (!u || typeof u.typ !== 'string') return;
  if (u.typ === 'snapshot') return pouzitSnimek(u as api.Snimek);
  zive = pouzit(u, zive, false);
  oznamit();
}

/* ------------------------------------------------------------------ oznámení na pozadí */

Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
});

function upozornit(typ: 'krok' | 'hotovo', krok?: string) {
  if (AppState.currentState === 'active') return;
  const n = ziskat().navsteva;
  const jmeno = n?.jmeno || 'Dítě';
  const v = vysetreniNavstevy();
  const nazevKroku = (v && postupy[v].kroky.find((k) => k.id === krok)?.nazev) || krok || '';
  Notifications.scheduleNotificationAsync({
    content: {
      title: typ === 'hotovo' ? cs.rodic.oznameni.hotovo(jmeno) : cs.rodic.oznameni.krok(jmeno, nazevKroku),
      body: typ === 'hotovo' ? 'Otevřete aplikaci a pochvalte ho.' : 'Hugo je u toho.',
    },
    trigger: null,
  }).catch(() => {});
}

export async function povolitOznameni() {
  try {
    const s = await Notifications.getPermissionsAsync();
    if (!s.granted && s.canAskAgain) await Notifications.requestPermissionsAsync();
  } catch {
    // bez oznámení to funguje taky
  }
}

/* ------------------------------------------------------------------ spojení */

const ODSTUPY = [1000, 2000, 5000, 10000];
let ws: WebSocket | null = null;
let pokus = 0;
let casovac: ReturnType<typeof setTimeout> | null = null;
let bezi = false;

async function obnovitSnimek(): Promise<boolean> {
  const t = await api.token();
  if (!t) return false;
  try {
    pouzitSnimek(await api.navsteva(ziskat().server, t));
    return true;
  } catch (e) {
    if (e instanceof api.ApiChyba && (e.status === 401 || e.status === 410 || e.status === 404)) {
      await odpojit();
    }
    return false;
  }
}

function naplanovat() {
  if (!bezi || casovac) return;
  const d = ODSTUPY[Math.min(pokus, ODSTUPY.length - 1)];
  pokus++;
  casovac = setTimeout(() => {
    casovac = null;
    void otevrit();
  }, d);
}

async function otevrit() {
  if (!bezi) return;
  const t = await api.token();
  if (!t) return void (bezi = false);
  nastavit({ spojeni: zive.udalosti.length ? 'obnovuji' : 'pripojuji' });
  const ok = await obnovitSnimek();
  if (!bezi) return;
  if (!ok && !(await api.token())) return; // odpojeno serverem
  try {
    const sock = new WebSocket(api.wsAdresa(ziskat().server, t));
    ws = sock;
    sock.onopen = () => {
      pokus = 0;
      nastavit({ spojeni: 'ano' });
      void odeslatFrontu();
    };
    sock.onmessage = (e) => prijato(String(e.data));
    sock.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      if (bezi) {
        nastavit({ spojeni: 'obnovuji' });
        naplanovat();
      }
    };
    sock.onerror = () => {
      // onclose přijde hned potom
    };
  } catch {
    naplanovat();
  }
}

export function spustit() {
  if (ziskat().demo) return spustitDemo();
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
  zastavitDemo();
}

export async function odpojit() {
  zastavit();
  await api.smazatToken();
  zmenit(() => ({ navsteva: null, demo: false, fronta: null }));
  zive = zacatek();
  oznamit();
}

/** Po připojení kódem / z QR. */
export async function pripojitKodem(server: string, kod: string) {
  const r = await api.pripojit(server, kod);
  await api.ulozitToken(r.token);
  zastavit();
  zive = zacatek();
  const v = r.navsteva?.vysetreni;
  zmenit((s) => ({
    server,
    navsteva: r.navsteva,
    demo: false,
    vysetreni: v === 'odber' || v === 'ekg' || v === 'uzv' ? v : s.vysetreni,
  }));
  void povolitOznameni();
  spustit();
  void odeslatPripravu();
}

/* znovu připojit po návratu z pozadí (Android spojení na pozadí často zavře) */
AppState.addEventListener('change', (s: AppStateStatus) => {
  if (s !== 'active') return;
  if (bezi && !ws && !casovac) void otevrit();
  else if (bezi) void obnovitSnimek();
});

/* ------------------------------------------------------------------ příprava → centrum (s frontou) */

function dataPripravy() {
  const s = ziskat();
  const v = vysetreniNavstevy() ?? s.vysetreni;
  return {
    ...(s.plan ? { plan: textPlanu(s.plan) } : {}),
    pripraveno: v ? s.hotovo[v] : [],
  };
}

/** Pošle plán a dokončené kroky. Když to nejde, uloží do fronty a zkusí později. Vrací true, když se poslalo. */
export async function odeslatPripravu(): Promise<boolean> {
  const s = ziskat();
  if (!s.navsteva) return false;
  const data = dataPripravy();
  if (s.demo) {
    if (data.plan) nastavit({ plan: data.plan });
    zmenit(() => ({ fronta: null }));
    return true;
  }
  const t = await api.token();
  if (!t) return false;
  try {
    await api.priprava(s.server, t, data);
    zmenit(() => ({ fronta: null }));
    return true;
  } catch (e) {
    if (e instanceof api.ApiChyba && (e.status === 401 || e.status === 410)) {
      await odpojit();
      return false;
    }
    zmenit(() => ({ fronta: data }));
    return false;
  }
}

async function odeslatFrontu() {
  if (ziskat().fronta) await odeslatPripravu();
}
setInterval(() => {
  if (ziskat().fronta && ziskat().navsteva) void odeslatFrontu();
}, 30000);

/* ------------------------------------------------------------------ ukázka bez serveru */

let demoCasovac: ReturnType<typeof setTimeout> | null = null;
let demoIndex = 0;

function demoDalsi() {
  if (demoIndex >= scenar.udalosti.length) {
    demoIndex = 0;
    pouzitSnimek({ udalosti: [] });
    demoCasovac = setTimeout(demoDalsi, scenar.krokSekund * 1000);
    return;
  }
  const u = { ...scenar.udalosti[demoIndex++], ts: Math.floor(Date.now() / 1000) } as Udalost;
  zive = pouzit(u, zive, false);
  oznamit();
  const posledni = demoIndex >= scenar.udalosti.length;
  demoCasovac = setTimeout(demoDalsi, (posledni ? scenar.pauzaNaKonciSekund : scenar.krokSekund) * 1000);
}

function spustitDemo() {
  zastavitDemo();
  demoIndex = 0;
  zive = { ...zacatek(), spojeni: 'ano' };
  oznamit();
  demoCasovac = setTimeout(demoDalsi, 800);
}

function zastavitDemo() {
  if (demoCasovac) clearTimeout(demoCasovac);
  demoCasovac = null;
}

export function zapnoutDemo() {
  zastavit();
  zmenit((s) => ({ navsteva: scenar.navsteva, demo: true, vysetreni: s.vysetreni ?? 'odber' }));
  spustitDemo();
}

export const kodDema = scenar.kod;
