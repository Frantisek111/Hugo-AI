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
import { hlasiZamek, platnaZmena, platnySnimek } from './snimek';
import { revizePohledu } from '../ucty/pohled';

export type Spojeni = 'pripojuji' | 'pripojeno' | 'odpojeno';

interface LiveState { snapshot: Snapshot | null; spojeni: Spojeni }

export const BEZ_SPOJENI = 'Přivolání se tady nemusí zobrazit. Použijte náhradní postup oddělení.';
export const vypadek = ({ snapshot, spojeni }: LiveState) =>
  spojeni === 'odpojeno' || (spojeni === 'pripojuji' && snapshot !== null);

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
    const data = precist(ev);
    if (!platnaZmena(name, data)) return prerusit(spojeni);
    jePripojeno(spojeni);
    eventHandlers.get(name)?.forEach((h) => { if (source === spojeni) h(data); });
  });
}

function set(next: Partial<LiveState>) {
  state = { ...state, ...next };
  listeners.forEach((l) => l());
}

let dalsiPokus: number | null = null;

function precist(ev: Event): unknown {
  try { return JSON.parse((ev as MessageEvent).data); } catch { return null; }
}

/** Po vadné zprávě už tomuto zdroji nevěříme. Další ping by jinak udržoval starý seznam živý. */
function prerusit(spojeni: EventSource, zamek = false) {
  if (source !== spojeni) return;
  source = null;
  prijimatUdalosti = false;
  spojeni.close();
  zastavitCasovace();
  const pokus = window.setTimeout(() => {
    if (dalsiPokus !== pokus) return;
    dalsiPokus = null;
    if (jeOdberatel()) connect();
  }, 3000);
  dalsiPokus = pokus;
  const skryt = zamek && pristup === 'plny';
  if (skryt) pristup = 'zamceno';
  set({ spojeni: 'odpojeno', ...(skryt && { snapshot: null }) });
  naKonecSpojeni?.(skryt ? 'zamceno' : undefined);
}

/**
 * Server posílá událost „ping“ každých 15 s. Spojení, které umře potichu (tablet vypadne z Wi-Fi),
 * prohlížeč neohlásí, takže po takovém tichu ho sami zahodíme: jinak by obrazovka dál hlásila
 * „Server připojen“ a nová naléhavá upozornění by nechodila.
 */
const TICHO_MS = 35_000;
const PRVNI_SNIMEK_MS = 15_000;
let hlidac: number | null = null;

function zastavitCasovace() {
  if (hlidac != null) window.clearTimeout(hlidac);
  if (dalsiPokus != null) window.clearTimeout(dalsiPokus);
  hlidac = dalsiPokus = null;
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
  }, prijimatUdalosti ? TICHO_MS : PRVNI_SNIMEK_MS);
  hlidac = casovac;
}

/** Ping patří jen k už ověřenému snímku. Neprodlouží čekání na první snímek. */
function jePripojeno(spojeni: EventSource) {
  if (source === spojeni && prijimatUdalosti) ziva(spojeni);
}

function zahoditCiziPohled() {
  // Cookie je společná pro všechny karty. Ani zamčený pohled cizího účtu sem nepatří.
  resetLive('odhlasen');
  naKonecSpojeni?.('jinyPohled');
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
    const snapshot = precist(ev);
    if (!platnySnimek(snapshot)) {
      if (snapshot && typeof snapshot === 'object' && 'revize_pohledu' in snapshot
        && snapshot.revize_pohledu !== revizePohledu()) return zahoditCiziPohled();
      return prerusit(spojeni, hlasiZamek(snapshot));
    }
    if (snapshot.revize_pohledu !== revizePohledu()) return zahoditCiziPohled();
    if (snapshot.zamceno) pristup = 'zamceno';
    if (pristup !== 'plny' && !snapshot.zamceno) {
      // Po návratu sítě se server o místním zámku ještě nemusel dozvědět.
      prijimatUdalosti = false;
      if (state.spojeni === 'pripojeno') set({ spojeni: 'pripojuji' });
      if (overitZamek) naKonecSpojeni?.();
      overitZamek = false;
      return;
    }
    prijimatUdalosti = true;
    overitZamek = true;
    ziva(spojeni);
    set({ snapshot, spojeni: 'pripojeno' });
  });
  attached.clear();
  // Telefon používá pro zobrazení přivolání celý snímek, výpadek musí poznat i z jednotlivé zprávy.
  attach('upozorneni');
  for (const name of eventHandlers.keys()) attach(name);
  // Samo připojení nepotvrzuje starý seznam volných medvídků. Počkáme na nový snímek.
  spojeni.onopen = () => {
    if (source === spojeni && !prijimatUdalosti && state.snapshot && state.spojeni === 'odpojeno') set({ spojeni: 'pripojuji' });
  };
  spojeni.onerror = () => {
    if (source !== spojeni) return;
    prijimatUdalosti = false;
    overitZamek = true;
    if (spojeni.readyState === EventSource.CLOSED) return prerusit(spojeni);
    // spojení se zrovna rozpadlo: ověříme, jestli je uživatel pořád přihlášený (deaktivace končí relaci hned)
    if (state.spojeni === 'pripojeno') {
      ziva(spojeni);
      set({ spojeni: 'pripojuji' });
    } else if (!state.snapshot) set({ spojeni: 'odpojeno' });
    naKonecSpojeni?.();
  };
}

/** Při výpadku nebo nesouladu zámku ověří účet přístup u serveru (ucty/ucet.ts). */
let naKonecSpojeni: ((duvod?: 'zamceno' | 'jinyPohled') => void) | null = null;
export function nastavitNaKonecSpojeni(fn: typeof naKonecSpojeni): void {
  naKonecSpojeni = fn;
}

const jeOdberatel = () => listeners.size > 0 || [...eventHandlers.values()].some((s) => s.size > 0);

/**
 * Zahodí spojení i snapshot. Po přihlášení, odhlášení, odemčení nebo přepnutí uživatele: každý uživatel dostává
 * jiná data (oddělení, zamčený snapshot bez údajů o dětech), takže nové spojení musí začít od nuly.
 */
export function resetLive(novyPristup: Pristup = 'plny'): void {
  pristup = novyPristup;
  prijimatUdalosti = false;
  // Kontrola účtu po neplatném snímku nesmí roztočit okamžité pokusy o nové připojení.
  if (dalsiPokus !== null && pristup !== 'odhlasen') {
    set({ snapshot: null, spojeni: 'odpojeno' });
    return;
  }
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

/** Po dokončení požadavku ověřit, že odpověď stále patří k zobrazenému předání. */
export const aktualniZiveUdaje = (): Readonly<LiveState> => state;

export function useLive(): LiveState {
  return useSyncExternalStore(subscribe, aktualniZiveUdaje);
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
