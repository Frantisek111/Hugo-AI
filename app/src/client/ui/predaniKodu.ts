import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';

// Obě okna s kódem mohou být v portálu. Pruh i přivolání potřebují jen možnost předání ukončit.
// Neukládáme tu kód, údaje rodiny ani kopii upozornění.
const predani: Array<() => void> = [];
const posluchaci = new Set<() => void>();
const oznamit = () => posluchaci.forEach((p) => p());
const posledni = () => predani.at(-1) ?? null;

export function usePredaniKodu(aktivni: boolean, zavrit: () => void) {
  const aktualni = useRef(zavrit);
  useLayoutEffect(() => { aktualni.current = zavrit; });
  useLayoutEffect(() => {
    if (!aktivni) return;
    const ukoncit = () => {
      if (posledni() === ukoncit) aktualni.current();
    };
    predani.push(ukoncit);
    oznamit();
    return () => {
      const i = predani.indexOf(ukoncit);
      if (i !== -1) predani.splice(i, 1);
      oznamit();
    };
  }, [aktivni]);
}

function sledovat(p: () => void) {
  posluchaci.add(p);
  return () => { posluchaci.delete(p); };
}

/** Vrácení obrazovky personálu nikdy samo nepřebírá ani nevyřizuje volání. */
export function useUkoncitPredaniKodu() {
  return useSyncExternalStore(sledovat, posledni, () => null);
}
