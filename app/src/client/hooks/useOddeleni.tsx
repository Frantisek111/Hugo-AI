import { createContext, useCallback, useContext, useEffect, useMemo, type ReactNode } from 'react';
import { useMatch, useSearchParams } from 'react-router-dom';
import { useRole } from './useRole';
import { useLive } from './useLive';
import { useUcet } from '../ucty/ucet';

const KEY = 'hugo-oddeleni';
const PARAM = 'oddeleni';

function ulozene(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

interface Ctx {
  /** vybrané oddělení; prázdné = všechna */
  oddeleni: string;
  /** Výsledky nesmějí po ztrátě oddělení samočinně rozšířit výběr. */
  nedostupneProVysledky: boolean;
  nastavit: (o: string, vyber?: URLSearchParams) => void;
}

const OddeleniCtx = createContext<Ctx>({ oddeleni: '', nedostupneProVysledky: false, nastavit: () => undefined });

/**
 * Globální výběr oddělení (horní lišta). Drží se v adrese (?oddeleni=…) a v localStorage:
 * adresa má přednost, takže odkaz funguje i na jiném počítači.
 */
export function OddeleniProvider({ children }: { children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const vysledky = !!useMatch('/vysledky');
  const pozadovane = params.get(PARAM) ?? ulozene();
  const { spravce, oddeleni: svoje } = useRole();
  const { snapshot, spojeni } = useLive();
  const { zamceno } = useUcet();
  let oddeleni = pozadovane;
  // Po odebrání prázdného oddělení nesmí zastaralý odkaz tiše skrýt celý přehled.
  const smazane = spravce && !zamceno && spojeni === 'pripojeno' && snapshot && oddeleni
    && !snapshot.nastaveni.oddeleni.includes(oddeleni);
  if (smazane) oddeleni = '';
  // Sestra smí jen svoje oddělení (server jiná stejně nepošle): cizí volba z adresy nebo z paměti se nahradí
  if (!spravce && oddeleni && !svoje.includes(oddeleni)) oddeleni = '';
  if (!spravce && svoje.length === 1) oddeleni = svoje[0];

  // V adrese i paměti zachováme neplatnou volbu až do výslovného obnovení filtrů.
  const nedostupneProVysledky = vysledky && !!pozadovane && !!snapshot
    && (oddeleni !== pozadovane || !snapshot.nastaveni.oddeleni.includes(pozadovane));

  const nastavit = useCallback(
    (o: string, vyber?: URLSearchParams) => {
      try {
        if (o) localStorage.setItem(KEY, o);
        else localStorage.removeItem(KEY);
      } catch {
        /* soukromé okno: volba platí jen do zavření */
      }
      const next = new URLSearchParams(vyber ?? params);
      if (o) next.set(PARAM, o);
      else next.delete(PARAM);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  useEffect(() => { if (smazane && !vysledky) nastavit(''); }, [smazane, vysledky, nastavit]);
  const hodnota = useMemo(() => ({ oddeleni, nedostupneProVysledky, nastavit }), [oddeleni, nedostupneProVysledky, nastavit]);
  return <OddeleniCtx.Provider value={hodnota}>{children}</OddeleniCtx.Provider>;
}

export function useOddeleni(): Ctx {
  return useContext(OddeleniCtx);
}
