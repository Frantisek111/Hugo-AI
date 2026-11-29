/**
 * Celý stav aplikace v jednom malém úložišti (AsyncStorage). Žádné účty, žádná analytika.
 * Token k návštěvě je zvlášť v SecureStore (viz net/api.ts).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import type { Plan, Vysetreni } from '../content/procedures';

export interface Navsteva {
  jmeno: string;
  vek?: string | number;
  vysetreni: Vysetreni | string;
  cas?: string;
  stav?: string;
}

export interface Pripravene {
  plan?: string;
  pripraveno?: string[];
}

export interface Stav {
  nacteno: boolean;
  /** null = ještě neproběhla úvodní otázka */
  domov: 'dite' | 'rodic' | null;
  vysetreni: Vysetreni | null;
  /** dokončené kroky doma, podle vyšetření */
  hotovo: Record<Vysetreni, string[]>;
  /** kroky, které Hugo s dítětem prošel v nemocnici (události „pruvodce“) */
  zNemocnice: Record<Vysetreni, string[]>;
  plan: Plan | null;
  /** id nálepek: „odber:gumicka“, „plan“, „statecny“ */
  nalepky: string[];
  hvezdy: number;
  ztlumeno: boolean;
  server: string;
  navsteva: Navsteva | null;
  demo: boolean;
  /** co se ještě nepodařilo poslat do centra */
  fronta: Pripravene | null;
  /** odškrtnuté položky „Před návštěvou“ (indexy) */
  odskrtnuto: number[];
  /** naposledy oslavené „hotovo“ z nemocnice (ts), ať se oslava neopakuje */
  oslavenoHotovo: number | null;
  /** Hugo domů: aktivovaný účet rodiče na tomto telefonu (token je v SecureStore) */
  hugoDoma: { ucet: string; jmeno: string; dite: string; server: string } | null;
  /** poslední známý stav pro offline zobrazení */
  domovCache: { medvidek: unknown; nastaveni: unknown; schranka: unknown[]; cas: string } | null;
}

const KLIC = 'hugo-nebojim-se/v1';
export const VYCHOZI_SERVER = 'https://centrum.hugo-ai.cz';

const prazdne = (): Stav => ({
  nacteno: false,
  domov: null,
  vysetreni: null,
  hotovo: { odber: [], ekg: [], uzv: [] },
  zNemocnice: { odber: [], ekg: [], uzv: [] },
  plan: null,
  nalepky: [],
  hvezdy: 0,
  ztlumeno: false,
  server: VYCHOZI_SERVER,
  navsteva: null,
  demo: false,
  fronta: null,
  odskrtnuto: [],
  oslavenoHotovo: null,
  hugoDoma: null,
  domovCache: null,
});

let stav: Stav = prazdne();
const posluchaci = new Set<() => void>();
let ukladani: ReturnType<typeof setTimeout> | null = null;

function ulozit() {
  if (ukladani) clearTimeout(ukladani);
  ukladani = setTimeout(() => {
    const { nacteno: _n, ...data } = stav;
    AsyncStorage.setItem(KLIC, JSON.stringify(data)).catch(() => {});
  }, 250);
}

export function zmenit(fn: (s: Stav) => Partial<Stav>) {
  stav = { ...stav, ...fn(stav) };
  posluchaci.forEach((p) => p());
  ulozit();
}

export const ziskat = () => stav;

export async function nacist() {
  try {
    const raw = await AsyncStorage.getItem(KLIC);
    if (raw) {
      const data = JSON.parse(raw) as Partial<Stav>;
      const z = prazdne();
      stav = {
        ...z,
        ...data,
        hotovo: { ...z.hotovo, ...data.hotovo },
        zNemocnice: { ...z.zNemocnice, ...data.zNemocnice },
        nacteno: true,
      };
    } else stav = { ...stav, nacteno: true };
  } catch {
    stav = { ...stav, nacteno: true };
  }
  posluchaci.forEach((p) => p());
}

export async function smazatVse() {
  await AsyncStorage.removeItem(KLIC).catch(() => {});
  stav = { ...prazdne(), nacteno: true };
  posluchaci.forEach((p) => p());
}

function odebirat(p: () => void) {
  posluchaci.add(p);
  return () => {
    posluchaci.delete(p);
  };
}

export function useStav<T>(vyber: (s: Stav) => T): T {
  return useSyncExternalStore(odebirat, () => vyber(stav));
}

/* ------------------------------------------------------------------ akce */

export const nalepkaKroku = (v: Vysetreni, krok: string) => `${v}:${krok}`;

/** Krok doma dokončený: nálepka + hvězda (jen poprvé). Vrací true, když je nový. */
export function dokoncitKrok(v: Vysetreni, krok: string): boolean {
  const uz = stav.hotovo[v].includes(krok);
  if (uz) return false;
  zmenit((s) => ({
    hotovo: { ...s.hotovo, [v]: [...s.hotovo[v], krok] },
    nalepky: [...new Set([...s.nalepky, nalepkaKroku(v, krok)])],
    hvezdy: s.hvezdy + 1,
  }));
  return true;
}

export function ulozitPlan(plan: Plan): boolean {
  const novy = !stav.nalepky.includes('plan');
  zmenit((s) => ({
    plan,
    nalepky: novy ? [...s.nalepky, 'plan'] : s.nalepky,
    hvezdy: novy ? s.hvezdy + 1 : s.hvezdy,
  }));
  return novy;
}

export function oznacitZNemocnice(v: Vysetreni, krok: string) {
  if (stav.zNemocnice[v].includes(krok)) return;
  zmenit((s) => ({ zNemocnice: { ...s.zNemocnice, [v]: [...s.zNemocnice[v], krok] } }));
}

export function odemknoutStatecny() {
  if (stav.nalepky.includes('statecny')) return;
  zmenit((s) => ({ nalepky: [...s.nalepky, 'statecny'], hvezdy: s.hvezdy + 1 }));
}
