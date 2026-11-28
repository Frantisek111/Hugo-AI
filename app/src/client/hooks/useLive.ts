/**
 * Živý stav aplikace ze serveru (SSE /api/udalosti). Jedno spojení pro celou aplikaci.
 *
 *   const { snapshot, spojeni } = useLive();
 *   const device = useDevice(id);
 *
 * snapshot je null jen do prvního načtení. Po výpadku se EventSource sám připojí znovu.
 * Po uložení přes api.* není nutné nic obnovovat – server pošle nový snapshot sám.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Device, Snapshot } from '@shared/schema';

export type Spojeni = 'pripojuji' | 'pripojeno' | 'odpojeno';

interface LiveState { snapshot: Snapshot | null; spojeni: Spojeni }

let state: LiveState = { snapshot: null, spojeni: 'pripojuji' };
const listeners = new Set<() => void>();
let source: EventSource | null = null;

/** FÁZE 2: další SSE události ("upozorneni", "rozhovor") – viz src/shared/udalosti.ts */
const eventHandlers = new Map<string, Set<(data: unknown) => void>>();
const attached = new Set<string>();
function attach(name: string) {
  if (!source || attached.has(name)) return;
  attached.add(name);
  source.addEventListener(name, (ev) => {
    let data: unknown;
    try { data = JSON.parse((ev as MessageEvent).data); } catch { return; }
    jePripojeno();
    eventHandlers.get(name)?.forEach((h) => h(data));
  });
}

function set(next: Partial<LiveState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

/** Krátký výpadek (EventSource se sám připojí znovu) se hned neukazuje jako „připojuji“, jinak stav bliká. */
const PRODLEVA_VYPADKU_MS = 2500;
let casovacVypadku: number | null = null;

/**
 * Server posílá událost „ping“ každých 15 s. Spojení, které umře potichu (tablet vypadne z Wi-Fi),
 * prohlížeč neohlásí, takže po takovém tichu ho sami zahodíme: jinak by obrazovka dál hlásila
 * „Server připojen“ a nová naléhavá upozornění by nechodila.
 */
const TICHO_MS = 35_000;
let hlidac: number | null = null;

function zastavitHlidace() {
  if (hlidac != null) window.clearTimeout(hlidac);
  hlidac = null;
}

/** Od serveru něco přišlo (nebo začíná nové spojení): ticho se měří od teď. */
function ziva() {
  zastavitHlidace();
  hlidac = window.setTimeout(() => {
    hlidac = null;
    source?.close();
    source = null;
    if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
    casovacVypadku = null;
    set({ spojeni: 'odpojeno' });
    connect();
  }, TICHO_MS);
}

function jePripojeno() {
  ziva();
  if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
  casovacVypadku = null;
  if (state.spojeni !== 'pripojeno') set({ spojeni: 'pripojeno' });
}

function connect() {
  if (source) return;
  source = new EventSource('/api/udalosti');
  ziva();
  source.addEventListener('ping', jePripojeno);
  source.addEventListener('snapshot', (ev) => {
    ziva();
    try {
      const snapshot = JSON.parse((ev as MessageEvent).data) as Snapshot;
      if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
      casovacVypadku = null;
      set({ snapshot, spojeni: 'pripojeno' });
    } catch {
      /* poškozená zpráva – počkáme na další */
    }
  });
  attached.clear();
  for (const name of eventHandlers.keys()) attach(name);
  source.onopen = jePripojeno;
  source.onerror = () => {
    if (source?.readyState === EventSource.CLOSED) {
      // prohlížeč se už nepokusí znovu: zahodíme spojení a zkusíme to sami za 3 s
      source = null;
      zastavitHlidace();
      set({ spojeni: 'odpojeno' });
      // Server spojení odmítl (401: odhlášen nebo deaktivován) nebo spadl: zeptáme se na stav účtu a zkusíme to znovu
      naKonecSpojeni?.();
      window.setTimeout(() => { if (jeOdberatel()) connect(); }, 3000);
      return;
    }
    // spojení se zrovna rozpadlo: ověříme, jestli je uživatel pořád přihlášený (deaktivace končí relaci hned)
    naKonecSpojeni?.();
    if (casovacVypadku != null || state.spojeni === 'odpojeno') return;
    casovacVypadku = window.setTimeout(() => {
      casovacVypadku = null;
      set({ spojeni: 'pripojuji' });
    }, PRODLEVA_VYPADKU_MS);
  };
}

/** Volá se, když prohlížeč spojení vzdal; účet pak ověří, jestli je uživatel pořád přihlášený (ucty/ucet.ts). */
let naKonecSpojeni: (() => void) | null = null;
export function nastavitNaKonecSpojeni(fn: (() => void) | null): void {
  naKonecSpojeni = fn;
}

const jeOdberatel = () => listeners.size > 0 || [...eventHandlers.values()].some((s) => s.size > 0);

/**
 * Zahodí spojení i snapshot. Po přihlášení, odhlášení, odemčení nebo přepnutí uživatele: každý uživatel dostává
 * jiná data (oddělení, zamčený snapshot bez údajů o dětech), takže nové spojení musí začít od nuly.
 */
export function resetLive(): void {
  source?.close();
  source = null;
  zastavitHlidace();
  if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
  casovacVypadku = null;
  attached.clear();
  set({ snapshot: null, spojeni: 'pripojuji' });
  if (jeOdberatel()) connect();
}

function subscribe(l: () => void) {
  listeners.add(l);
  connect();
  return () => listeners.delete(l);
}

export function useLive(): LiveState {
  return useSyncExternalStore(subscribe, () => state);
}

export function useDevice(id: string | undefined): Device | undefined {
  const { snapshot } = useLive();
  return snapshot?.zarizeni.find((d) => d.id === id);
}

/**
 * Odběr pojmenované SSE události, např.
 *   useSseEvent<{ akce: 'nove' | 'zmena'; upozorneni: Upozorneni }>('upozorneni', (d) => ...)
 */
export function useSseEvent<T>(name: string, handler: (data: T) => void): void {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    const h = (d: unknown) => ref.current(d as T);
    if (!eventHandlers.has(name)) eventHandlers.set(name, new Set());
    eventHandlers.get(name)!.add(h);
    connect();
    attach(name);
    return () => { eventHandlers.get(name)?.delete(h); };
  }, [name]);
}
