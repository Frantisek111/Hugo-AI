import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Navsteva } from '@shared/vysetreni';
import { api, ApiChyba } from '../api';
import { useLive } from './useLive';
import { useOddeleni } from './useOddeleni';

const INTERVAL_MS = 15_000;

export function pocetCekajicich(navstevy: readonly Navsteva[], oddeleni: string): number {
  return navstevy.filter((n) => n.stav === 'ceka' && (!oddeleni || n.oddeleni === oddeleni)).length;
}

interface Cekarna {
  /** Jen návštěvy z vybraného oddělení. null značí první načítání. */
  cekajici: Navsteva[] | null;
  chyba: string;
  obnovit: () => void;
  pridat: (n: Navsteva) => void;
  vyradit: (id: string) => void;
  pozvanka: (id: string, vyprsi: string | null) => void;
}

const Kontext = createContext<Cekarna | null>(null);

/**
 * Jedna čekárna pro odznak v menu, obě nástěnky a průvodce vydáním. Žije jen po dobu
 * odemčené relace. Změnu na jiné stanici zachytí nový snímek nebo pravidelný dotaz.
 */
export function CekarnaProvider({ children }: { children: ReactNode }) {
  const { oddeleni } = useOddeleni();
  const { snapshot, spojeni } = useLive();
  const [seznam, setSeznam] = useState<Navsteva[] | null>(null);
  const [chyba, setChyba] = useState('');
  const dotaz = useRef<AbortController>();
  const obnovit = useCallback(() => {
    if (document.hidden) return;
    dotaz.current?.abort();
    const radic = new AbortController();
    dotaz.current = radic;
    const lhuta = window.setTimeout(() => radic.abort(), 10_000);
    void api.navstevy.seznam('ceka', radic.signal).then((data) => {
      if (dotaz.current !== radic) return;
      setSeznam(data.filter((n) => n.stav === 'ceka' && !n.zarizeni && !n.konec && !n.anonymizovano));
      setChyba('');
    }).catch((e) => {
      if (dotaz.current === radic) setChyba(e instanceof ApiChyba ? e.message : 'Čekající návštěvy se nepodařilo načíst.');
    }).finally(() => {
      window.clearTimeout(lhuta);
      if (dotaz.current === radic) dotaz.current = undefined;
    });
  }, []);

  useEffect(() => {
    obnovit();
    const casovac = window.setInterval(obnovit, INTERVAL_MS);
    document.addEventListener('visibilitychange', obnovit);
    window.addEventListener('online', obnovit);
    return () => {
      dotaz.current?.abort();
      dotaz.current = undefined;
      window.clearInterval(casovac);
      document.removeEventListener('visibilitychange', obnovit);
      window.removeEventListener('online', obnovit);
    };
  }, [obnovit, spojeni]);

  const hodnota = useMemo<Cekarna>(() => {
    const vydane = new Set(Object.values(snapshot?.navstevy ?? {}).map((n) => n.id));
    return {
      cekajici: seznam?.filter((n) => (!oddeleni || n.oddeleni === oddeleni) && !vydane.has(n.id)) ?? null,
      chyba, obnovit,
      pridat: (n) => {
        setSeznam((stare) => [n, ...(stare ?? []).filter((x) => x.id !== n.id)]);
        obnovit();
      },
      vyradit: (id) => {
        setSeznam((stare) => stare?.filter((x) => x.id !== id) ?? null);
        obnovit();
      },
      pozvanka: (id, vyprsi) => {
        setSeznam((stare) => stare?.map((n) => n.id === id
          ? { ...n, rodic: vyprsi ? { pozvan: true, pripojen: false, vyprsi } : undefined }
          : n) ?? null);
        obnovit();
      },
    };
  }, [seznam, oddeleni, chyba, obnovit, snapshot?.navstevy]);

  return createElement(Kontext.Provider, { value: hodnota }, children);
}

export function useCekarna(): Cekarna {
  const cekarna = useContext(Kontext);
  if (!cekarna) throw new Error('Chybí zdroj čekajících návštěv.');
  return cekarna;
}

export function useCekajiciNavstevy(): number {
  return useCekarna().cekajici?.length ?? 0;
}
