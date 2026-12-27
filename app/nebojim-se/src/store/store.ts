/**
 * Dětský postup a místní nastavení. Oba přístupové tokeny patří jen do SecureStore.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { textPlanu, type Plan, type Vysetreni } from '../content/procedures';
import { jeObjekt, jeVysetreni, obnovitStav, type RozdelanaLekce, type RozdelanyPlan } from './obnova';
import { sLimitem } from './spusteni';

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
  chybaUlozeni: 'cteni' | 'zapis' | null;
  /** null = ještě neproběhla úvodní otázka */
  domov: 'dite' | 'rodic' | null;
  vysetreni: Vysetreni | null;
  /** dokončené kroky doma, podle vyšetření */
  hotovo: Record<Vysetreni, string[]>;
  rozdelano: Partial<Record<Vysetreni, RozdelanaLekce>>;
  rozdelanyPlan: RozdelanyPlan | null;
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
  /** Místní identifikátor dvojice pozvánka + token. Není přístupovým údajem. */
  vazba: string | null;
  sdileni: boolean;
  /** co se ještě nepodařilo poslat do centra */
  fronta: Pripravene | null;
  /** odškrtnuté položky „Před návštěvou“ (indexy) */
  odskrtnuto: number[];
  /** Hugo domů: aktivovaný účet rodiče na tomto telefonu (token je v SecureStore) */
  hugoDoma: { ucet: string; server: string } | null;
}

const KLIC = 'hugo-nebojim-se/v1';

const prazdne = (): Stav => ({
  nacteno: false,
  chybaUlozeni: null,
  domov: null,
  vysetreni: null,
  hotovo: { odber: [], ekg: [], uzv: [] },
  rozdelano: {},
  rozdelanyPlan: null,
  zNemocnice: { odber: [], ekg: [], uzv: [] },
  plan: null,
  nalepky: [],
  hvezdy: 0,
  ztlumeno: false,
  server: '',
  navsteva: null,
  demo: false,
  vazba: null,
  sdileni: false,
  fronta: null,
  odskrtnuto: [],
  hugoDoma: null,
});

let stav: Stav = prazdne();
const posluchaci = new Set<() => void>();
let zapis = Promise.resolve();
let revize = 0;
let cteni: Promise<void> | undefined;
let mazani = false;
const oznamit = () => posluchaci.forEach((p) => p());
const zamceno = () => mazani || stav.chybaUlozeni === 'cteni' || (!stav.nacteno && !!cteni);

// Zapisujeme ihned po změně karty. Pořadí platí i pro „Smazat vše“ a chyby disku.
function zapsat(s: Stav, cislo: number) {
  const { nacteno: _n, chybaUlozeni: _ch, navsteva, ...zbytek } = s;
  // Jméno a termín patří k rodičovskému přístupu. Učební postup je k obnovení nepotřebuje.
  const data = { ...zbytek, navsteva: navsteva && !s.demo ? { jmeno: '', vysetreni: navsteva.vysetreni } : null };
  const ulozeni = zapis.then(() => {
    if (cislo !== revize) return;
    return AsyncStorage.setItem(KLIC, JSON.stringify(data));
  });
  zapis = ulozeni.catch(() => {});
  return ulozeni;
}

export async function ulozitZnovu() {
  if (zamceno()) return;
  cteni = undefined;
  const cislo = ++revize;
  let chyba: Stav['chybaUlozeni'] = null;
  try {
    await sLimitem(zapsat(stav, cislo));
  } catch {
    chyba = 'zapis';
  }
  if (cislo === revize && stav.chybaUlozeni !== 'cteni' && chyba !== stav.chybaUlozeni) {
    stav = { ...stav, chybaUlozeni: chyba };
    oznamit();
  }
}

export function zmenit(fn: (s: Stav) => Partial<Stav>) {
  if (zamceno()) return;
  stav = { ...stav, ...fn(stav) };
  oznamit();
  void ulozitZnovu();
}

export const ziskat = () => stav;

async function precist(aktualni: () => boolean) {
  await zapis;
  if (!aktualni()) return;
  const raw = await AsyncStorage.getItem(KLIC);
  if (!aktualni()) return;
  const data: unknown = raw === null ? {} : JSON.parse(raw);
  const novy = obnovitStav(data, prazdne());
  // Starší verze ukládala jména a schránku rodiče k dětskému postupu.
  if (jeObjekt(data) && ('domovCache' in data || (jeObjekt(data.hugoDoma) && 'jmeno' in data.hugoDoma)
    || (jeObjekt(data.navsteva) && (data.navsteva.jmeno || data.navsteva.cas || data.navsteva.vek)))) {
    try {
      await zapsat(novy, revize);
    } catch {
      novy.chybaUlozeni = 'zapis';
    }
  }
  return novy;
}

export function nacist(): Promise<void> {
  if (mazani) return Promise.resolve();
  if (cteni) return cteni;
  // Opakování po vypršení má stejnou revizi disku, ale jiné čtení.
  const cislo = revize;
  const aktualni = (): boolean => cteni === pokus && cislo === revize;
  const pokus: Promise<void> = sLimitem(precist(aktualni)).then(
    (novy) => {
      if (aktualni() && novy) stav = novy;
    },
    () => {
      if (aktualni()) stav = { ...stav, nacteno: true, chybaUlozeni: 'cteni' };
    },
  ).finally(() => {
    if (!aktualni()) return;
    cteni = undefined;
    oznamit();
  });
  cteni = pokus;
  if (stav.chybaUlozeni === 'cteni') {
    stav = { ...stav, nacteno: false, chybaUlozeni: null };
    oznamit();
  }
  return pokus;
}

/** Zamkneme postup ihned. Odemknout ho smí až volající po potvrzení všech částí smazání. */
export async function zahajitSmazani() {
  const cislo = ++revize;
  cteni = undefined;
  mazani = true;
  stav = prazdne();
  const smazani = zapis.then(() => AsyncStorage.removeItem(KLIC));
  zapis = smazani.catch(() => {});
  oznamit();
  await smazani;
  return function potvrdit() {
    if (!mazani || revize !== cislo) return false;
    mazani = false;
    stav = { ...stav, nacteno: true };
    oznamit();
    return true;
  };
}

export async function smazatVse() {
  const potvrdit = await sLimitem(zahajitSmazani());
  if (!potvrdit()) throw new Error('Smazání už není aktuální');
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

export function ulozitLekci(v: Vysetreni, lekce: RozdelanaLekce) {
  if (stav.hotovo[v].includes(lekce.krok)) return;
  zmenit((s) => ({ rozdelano: { ...s.rozdelano, [v]: lekce } }));
}

/** Posílá se jen výsledek, nikdy rozpracovaná volba nebo postup pro jiné vyšetření. */
export function dataPripravy(s: Stav): Pripravene | null {
  const v = s.navsteva?.vysetreni;
  if (s.demo || !jeVysetreni(v)) return null;
  return { pripraveno: s.hotovo[v], ...(s.plan ? { plan: textPlanu(s.plan) } : {}) };
}

function sFrontou(s: Stav, zmena: Partial<Stav>, v: Vysetreni | null): Partial<Stav> {
  if (!s.sdileni || !s.vazba || !v || v !== s.navsteva?.vysetreni) return zmena;
  // Další dokončené kroky nesmí přibalit plán uložený mezitím pro jiné vyšetření.
  return {
    ...zmena,
    fronta: {
      ...s.fronta,
      ...(zmena.hotovo ? { pripraveno: zmena.hotovo[v] } : {}),
      ...(zmena.plan ? { plan: textPlanu(zmena.plan) } : {}),
    },
  };
}

/** Krok doma dokončený: nálepka + hvězda (jen poprvé). Vrací true, když je nový. */
export function dokoncitKrok(v: Vysetreni, krok: string): boolean {
  const uz = stav.hotovo[v].includes(krok);
  if (uz) return false;
  zmenit((s) => sFrontou(s, {
    hotovo: { ...s.hotovo, [v]: [...s.hotovo[v], krok] },
    rozdelano: { ...s.rozdelano, [v]: undefined },
    nalepky: [...new Set([...s.nalepky, nalepkaKroku(v, krok)])],
    hvezdy: s.hvezdy + 1,
  }, v));
  return true;
}

export function ulozitPlan(plan: Plan): boolean {
  const novy = !stav.nalepky.includes('plan');
  zmenit((s) => sFrontou(s, {
    plan,
    rozdelanyPlan: null,
    nalepky: novy ? [...s.nalepky, 'plan'] : s.nalepky,
    hvezdy: novy ? s.hvezdy + 1 : s.hvezdy,
  }, s.vysetreni));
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
