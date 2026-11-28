/**
 * Drobné sdílené stavy mobilní aplikace: systémové Zpět, téma, vybrané oddělení, tikající čas.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { nativni } from './native';

/* ------------------------------------------------------------------ systémové tlačítko Zpět */

/** Zásobník otevřených listů a oken: Zpět zavře nejdřív to nejvyšší. */
const zasobnik: { id: number; zavrit: () => void }[] = [];
let dalsiId = 1;

/** Dokud je `aktivni`, systémové Zpět zavolá `zavrit` (list, dialog, přivolání s PINem…). */
export function useZpet(aktivni: boolean, zavrit: () => void): void {
  const ref = useRef(zavrit);
  ref.current = zavrit;
  useEffect(() => {
    if (!aktivni) return;
    const id = dalsiId++;
    zasobnik.push({ id, zavrit: () => ref.current() });
    return () => {
      const i = zasobnik.findIndex((z) => z.id === id);
      if (i >= 0) zasobnik.splice(i, 1);
    };
  }, [aktivni]);
}

/** Nativní aplikace volá window.hugoBack(); vrací true, když stránka Zpět obsloužila sama. */
export function nainstalovatZpet(navigovatZpet: () => boolean): void {
  window.hugoBack = () => {
    const horni = zasobnik[zasobnik.length - 1];
    if (horni) {
      horni.zavrit();
      return true;
    }
    return navigovatZpet();
  };
}

/* ------------------------------------------------------------------ téma (sdílí klíč s počítačem) */

export type VolbaTematu = 'system' | 'light' | 'dark';
const KLIC_TEMATU = 'hugo-tema';
const posluchaciTematu = new Set<() => void>();

function ulozenaVolba(): VolbaTematu {
  try {
    const t = localStorage.getItem(KLIC_TEMATU);
    return t === 'dark' || t === 'light' ? t : 'system';
  } catch {
    return 'system';
  }
}

const systemTmave = () => window.matchMedia('(prefers-color-scheme: dark)').matches;

export function pouzitTema(): void {
  const volba = ulozenaVolba();
  const tmave = volba === 'dark' || (volba === 'system' && systemTmave());
  document.documentElement.setAttribute('data-theme', tmave ? 'dark' : 'light');
  const barva = getComputedStyle(document.documentElement).getPropertyValue('--linen').trim() || (tmave ? '#0b1618' : '#edf1ef');
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', barva);
  nativni.barvaLisht(barva, tmave);
  posluchaciTematu.forEach((l) => l());
}

export function nastavitTema(v: VolbaTematu): void {
  try {
    if (v === 'system') localStorage.removeItem(KLIC_TEMATU);
    else localStorage.setItem(KLIC_TEMATU, v);
  } catch {
    /* jen do zavření aplikace */
  }
  pouzitTema();
}

export function useTema(): VolbaTematu {
  return useSyncExternalStore(
    (l) => {
      posluchaciTematu.add(l);
      return () => posluchaciTematu.delete(l);
    },
    ulozenaVolba,
  );
}

if (typeof window !== 'undefined') {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (ulozenaVolba() === 'system') pouzitTema();
  });
}

/* ------------------------------------------------------------------ vybrané oddělení */

const KLIC_ODDELENI = 'hugo-m-oddeleni';
const posluchaciOddeleni = new Set<() => void>();

function nactiOddeleni(): string {
  try {
    return localStorage.getItem(KLIC_ODDELENI) ?? '';
  } catch {
    return '';
  }
}

export function nastavitOddeleni(o: string): void {
  try {
    if (o) localStorage.setItem(KLIC_ODDELENI, o);
    else localStorage.removeItem(KLIC_ODDELENI);
  } catch {
    /* jen do zavření aplikace */
  }
  posluchaciOddeleni.forEach((l) => l());
}

/** Vybrané oddělení; prázdné = všechna, která uživatel smí vidět. Cizí volba se zahodí. */
export function useVybraneOddeleni(povolena: string[]): string {
  const ulozene = useSyncExternalStore(
    (l) => {
      posluchaciOddeleni.add(l);
      return () => posluchaciOddeleni.delete(l);
    },
    nactiOddeleni,
  );
  if (povolena.length === 1) return povolena[0];
  return ulozene && povolena.includes(ulozene) ? ulozene : '';
}

/* ------------------------------------------------------------------ čas */

/** „Teď“, které se obnovuje (čekání na přivolání, „naposledy viděn“). */
export function useTed(ms = 1000): number {
  const [ted, setTed] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTed(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ted;
}

export const hhmm = (iso: string | undefined | null): string => {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' });
};

/** „6 let“, „1 rok“, „3 roky“ */
export function let_(vek: string | number): string {
  const n = Number(vek);
  return `${vek} ${n === 1 ? 'rok' : n >= 2 && n <= 4 ? 'roky' : 'let'}`;
}
