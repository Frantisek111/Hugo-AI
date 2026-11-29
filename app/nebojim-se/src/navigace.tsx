/** Malá navigace: zásobník obrazovek + systémové Zpět. Bez knihovny, ať je aplikace lehká. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { BackHandler } from 'react-native';
import type { Vysetreni } from './content/procedures';

export type Trasa =
  | { jmeno: 'uvod' }
  | { jmeno: 'volba' }
  | { jmeno: 'mapa' }
  | { jmeno: 'lekce'; vysetreni: Vysetreni; krok: string }
  | { jmeno: 'plan' }
  | { jmeno: 'sbirka' }
  | { jmeno: 'rodic' };

interface Nav {
  trasa: Trasa;
  hloubka: number;
  smer: 1 | -1;
  jit: (t: Trasa) => void;
  zpet: () => void;
  nahradit: (t: Trasa) => void;
  znovu: (t: Trasa) => void;
}

const Kontext = createContext<Nav | null>(null);

export function NavProvider({ start, children }: { start: Trasa; children: ReactNode }) {
  const [zasobnik, setZasobnik] = useState<Trasa[]>([start]);
  const [smer, setSmer] = useState<1 | -1>(1);
  const jit = useCallback((t: Trasa) => {
    setSmer(1);
    setZasobnik((z) => [...z, t]);
  }, []);
  const zpet = useCallback(() => {
    setSmer(-1);
    setZasobnik((z) => (z.length > 1 ? z.slice(0, -1) : z));
  }, []);
  const nahradit = useCallback((t: Trasa) => {
    setSmer(1);
    setZasobnik((z) => [...z.slice(0, -1), t]);
  }, []);
  const znovu = useCallback((t: Trasa) => {
    setSmer(1);
    setZasobnik([t]);
  }, []);

  useEffect(() => {
    const s = BackHandler.addEventListener('hardwareBackPress', () => {
      if (zasobnik.length <= 1) return false;
      zpet();
      return true;
    });
    return () => s.remove();
  }, [zasobnik.length, zpet]);

  const hodnota = useMemo(
    () => ({ trasa: zasobnik[zasobnik.length - 1], hloubka: zasobnik.length, smer, jit, zpet, nahradit, znovu }),
    [zasobnik, smer, jit, zpet, nahradit, znovu],
  );
  return <Kontext.Provider value={hodnota}>{children}</Kontext.Provider>;
}

export function useNav(): Nav {
  const n = useContext(Kontext);
  if (!n) throw new Error('useNav mimo NavProvider');
  return n;
}
