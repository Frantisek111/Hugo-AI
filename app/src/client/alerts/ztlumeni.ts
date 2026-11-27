import { useCallback, useEffect, useSyncExternalStore } from 'react';

/**
 * Dočasné ztlumení zvuku upozornění jen pro TENTO počítač (localStorage do zadaného času, pak se samo zruší).
 * Globální přepínač v Nastavení se nemění. Červený pruh a oznámení prohlížeče zůstávají vždy.
 * Naléhavé upozornění, které eskaluje, zazní i při ztlumení (bezpečí pacienta).
 */
const KEY = 'hugo-ztlumit-do';
export const VYCHOZI_MINUT = 15;

function nacist(): number | null {
  try {
    const v = Number(localStorage.getItem(KEY));
    return Number.isFinite(v) && v > Date.now() ? v : null;
  } catch {
    return null;
  }
}

let konec: number | null = nacist();
const odberatele = new Set<() => void>();
let casovac: number | null = null;

function oznamit() {
  odberatele.forEach((l) => l());
}

function naplanovatKonec() {
  if (casovac != null) window.clearTimeout(casovac);
  casovac = null;
  if (konec == null) return;
  const za = konec - Date.now();
  if (za <= 0) {
    nastavit(null);
    return;
  }
  // setTimeout má strop kolem 24 dní; ztlumení je v minutách, takže to stačí
  casovac = window.setTimeout(() => nastavit(null), za + 50);
}

function nastavit(do_: number | null) {
  konec = do_;
  try {
    if (do_ == null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, String(do_));
  } catch {
    /* soukromé okno: ztlumení platí jen do zavření stránky */
  }
  naplanovatKonec();
  oznamit();
}

function subscribe(l: () => void) {
  odberatele.add(l);
  return () => odberatele.delete(l);
}

export function ztlumitNa(minut: number = VYCHOZI_MINUT): void {
  nastavit(Date.now() + minut * 60_000);
}

export function zapnoutZvuk(): void {
  nastavit(null);
}

/** Čas konce ztlumení (ms), nebo null, když je zvuk zapnutý. Sleduje i vypršení. */
export function useZtlumeni(): { do: number | null; ztlumeno: boolean; text: string | null; ztlumit: (minut?: number) => void; zapnout: () => void } {
  useEffect(() => {
    naplanovatKonec();
  }, []);
  const hodnota = useSyncExternalStore(subscribe, () => konec);
  const ztlumit = useCallback((m?: number) => ztlumitNa(m), []);
  const platne = hodnota != null && hodnota > Date.now() ? hodnota : null;
  return {
    do: platne,
    ztlumeno: platne != null,
    text: platne != null ? new Date(platne).toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit' }) : null,
    ztlumit,
    zapnout: zapnoutZvuk,
  };
}
