import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useSearchParams } from 'react-router-dom';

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
  nastavit: (o: string) => void;
}

const OddeleniCtx = createContext<Ctx>({ oddeleni: '', nastavit: () => undefined });

/**
 * Globální výběr oddělení (horní lišta). Drží se v adrese (?oddeleni=…) a v localStorage:
 * adresa má přednost, takže odkaz funguje i na jiném počítači.
 */
export function OddeleniProvider({ children }: { children: ReactNode }) {
  const [params, setParams] = useSearchParams();
  const zAdresy = params.get(PARAM);
  const oddeleni = zAdresy ?? ulozene();

  const nastavit = useCallback(
    (o: string) => {
      try {
        if (o) localStorage.setItem(KEY, o);
        else localStorage.removeItem(KEY);
      } catch {
        /* soukromé okno: volba platí jen do zavření */
      }
      const next = new URLSearchParams(params);
      if (o) next.set(PARAM, o);
      else next.delete(PARAM);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  const hodnota = useMemo(() => ({ oddeleni, nastavit }), [oddeleni, nastavit]);
  return <OddeleniCtx.Provider value={hodnota}>{children}</OddeleniCtx.Provider>;
}

export function useOddeleni(): Ctx {
  return useContext(OddeleniCtx);
}
