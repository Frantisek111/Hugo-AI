/**
 * Živý stav aplikace ze serveru (SSE /api/udalosti). Jedno spojení pro celou aplikaci.
 *
 *   const { snapshot, spojeni } = useLive();
 *   const device = useDevice(id);
 *
 * snapshot je null do prvního načtení i po změně přístupu. Po výpadku se EventSource sám připojí znovu.
 * Po uložení přes api.* není nutné nic obnovovat – server pošle nový snapshot sám.
 */
import { useEffect, useRef, useSyncExternalStore } from 'react';
import type { Device, Snapshot } from '@shared/schema';

export type Spojeni = 'pripojuji' | 'pripojeno' | 'odpojeno';

interface LiveState { snapshot: Snapshot | null; spojeni: Spojeni }

let state: LiveState = { snapshot: null, spojeni: 'pripojuji' };
const listeners = new Set<() => void>();
let source: EventSource | null = null;
type Pristup = 'plny' | 'zamceno' | 'odhlasen';
let pristup: Pristup = 'plny';
// Server posílá jako první snapshot. Při odemčení může plný snapshot předběhnout odpověď na POST.
let prijimatUdalosti = false;

/** FÁZE 2: další SSE události ("upozorneni", "rozhovor") – viz src/shared/udalosti.ts */
const eventHandlers = new Map<string, Set<(data: unknown) => void>>();
const attached = new Set<string>();
function attach(name: string) {
  if (!source || attached.has(name)) return;
  attached.add(name);
  const spojeni = source;
  spojeni.addEventListener(name, (ev) => {
    if (source !== spojeni || !prijimatUdalosti || (pristup === 'zamceno' && name !== 'upozorneni')) return;
    let data: unknown;
    try { data = JSON.parse((ev as MessageEvent).data); } catch { return; }
    jePripojeno(spojeni);
    eventHandlers.get(name)?.forEach((h) => { if (source === spojeni) h(data); });
  });
}

function set(next: Partial<LiveState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

/** Krátký výpadek (EventSource se sám připojí znovu) se hned neukazuje jako „připojuji“, jinak stav bliká. */
const PRODLEVA_VYPADKU_MS = 2500;
let casovacVypadku: number | null = null;
let dalsiPokus: number | null = null;

/**
 * Server posílá událost „ping“ každých 15 s. Spojení, které umře potichu (tablet vypadne z Wi-Fi),
 * prohlížeč neohlásí, takže po takovém tichu ho sami zahodíme: jinak by obrazovka dál hlásila
 * „Server připojen“ a nová naléhavá upozornění by nechodila.
 */
const TICHO_MS = 35_000;
let hlidac: number | null = null;

function zastavitCasovace() {
  if (hlidac != null) window.clearTimeout(hlidac);
  if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
  if (dalsiPokus != null) window.clearTimeout(dalsiPokus);
  hlidac = casovacVypadku = dalsiPokus = null;
}

/** Od serveru něco přišlo (nebo začíná nové spojení): ticho se měří od teď. */
function ziva(spojeni: EventSource) {
  if (hlidac != null) window.clearTimeout(hlidac);
  const casovac = window.setTimeout(() => {
    if (source !== spojeni || hlidac !== casovac) return;
    source = null;
    spojeni.close();
    zastavitCasovace();
    set({ spojeni: 'odpojeno' });
    naKonecSpojeni?.();
    if (jeOdberatel()) connect();
  }, TICHO_MS);
  hlidac = casovac;
}

function jePripojeno(spojeni: EventSource) {
  if (source !== spojeni) return;
  ziva(spojeni);
  if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
  casovacVypadku = null;
  if (state.spojeni !== 'pripojeno') set({ spojeni: 'pripojeno' });
}

function connect() {
  if (source || dalsiPokus != null || pristup === 'odhlasen') return;
  const spojeni = new EventSource('/api/udalosti');
  source = spojeni;
  prijimatUdalosti = false;
  let overitZamek = true;
  ziva(spojeni);
  spojeni.addEventListener('ping', () => jePripojeno(spojeni));
  spojeni.addEventListener('snapshot', (ev) => {
    if (source !== spojeni) return;
    try {
      const snapshot = JSON.parse((ev as MessageEvent).data) as Snapshot;
      if (snapshot.zamceno) pristup = 'zamceno';
      prijimatUdalosti = pristup === 'plny' || snapshot.zamceno === true;
      if (!prijimatUdalosti) {
        // Po návratu sítě se server o místním zámku ještě nemusel dozvědět.
        if (overitZamek) naKonecSpojeni?.();
        overitZamek = false;
        return;
      }
      overitZamek = true;
      ziva(spojeni);
      if (casovacVypadku != null) window.clearTimeout(casovacVypadku);
      casovacVypadku = null;
      set({ snapshot, spojeni: 'pripojeno' });
    } catch {
      /* poškozená zpráva – počkáme na další */
    }
  });
  attached.clear();
  for (const name of eventHandlers.keys()) attach(name);
  spojeni.onopen = () => jePripojeno(spojeni);
  spojeni.onerror = () => {
    if (source !== spojeni) return;
    prijimatUdalosti = false;
    overitZamek = true;
    if (spojeni.readyState === EventSource.CLOSED) {
      // prohlížeč se už nepokusí znovu: zahodíme spojení a zkusíme to sami za 3 s
      source = null;
      zastavitCasovace();
      const pokus = window.setTimeout(() => {
        if (dalsiPokus !== pokus) return;
        dalsiPokus = null;
        if (jeOdberatel()) connect();
      }, 3000);
      dalsiPokus = pokus;
      set({ spojeni: 'odpojeno' });
      // Server spojení odmítl (401: odhlášen nebo deaktivován) nebo spadl: zeptáme se na stav účtu a zkusíme to znovu
      naKonecSpojeni?.();
      return;
    }
    // spojení se zrovna rozpadlo: ověříme, jestli je uživatel pořád přihlášený (deaktivace končí relaci hned)
    naKonecSpojeni?.();
    if (source !== spojeni || casovacVypadku != null || state.spojeni === 'odpojeno') return;
    const prodleva = window.setTimeout(() => {
      if (source !== spojeni || casovacVypadku !== prodleva) return;
      casovacVypadku = null;
      set({ spojeni: 'pripojuji' });
    }, PRODLEVA_VYPADKU_MS);
    casovacVypadku = prodleva;
  };
}

/** Při výpadku nebo nesouladu zámku ověří účet přístup u serveru (ucty/ucet.ts). */
let naKonecSpojeni: (() => void) | null = null;
export function nastavitNaKonecSpojeni(fn: (() => void) | null): void {
  naKonecSpojeni = fn;
}

const jeOdberatel = () => listeners.size > 0 || [...eventHandlers.values()].some((s) => s.size > 0);

/**
 * Zahodí spojení i snapshot. Po přihlášení, odhlášení, odemčení nebo přepnutí uživatele: každý uživatel dostává
 * jiná data (oddělení, zamčený snapshot bez údajů o dětech), takže nové spojení musí začít od nuly.
 */
export function resetLive(novyPristup: Pristup = 'plny'): void {
  pristup = novyPristup;
  const stare = source;
  source = null;
  stare?.close();
  zastavitCasovace();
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
