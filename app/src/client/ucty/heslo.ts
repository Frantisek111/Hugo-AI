import { useLayoutEffect, useRef, useState } from 'react';

/** Po návratu ke sdílené obrazovce nesmí jít odeslat údaje rozepsané před odchodem. */
export function usePriSkryti(smazat: () => void) {
  const posledni = useRef(smazat);
  useLayoutEffect(() => { posledni.current = smazat; });
  useLayoutEffect(() => {
    const skryt = () => posledni.current();
    const viditelnost = () => { if (document.hidden) skryt(); };
    document.addEventListener('visibilitychange', viditelnost);
    window.addEventListener('pagehide', skryt);
    return () => {
      document.removeEventListener('visibilitychange', viditelnost);
      window.removeEventListener('pagehide', skryt);
    };
  }, []);
}

/** Zobrazení se týká jen právě vyplněného hesla. Po chybě se další pokus píše skrytě. */
export function useViditelnostHesla(hodnota: string, zmenit: (hodnota: string) => void) {
  const [videt, nastavit] = useState(false);
  usePriSkryti(() => {
    nastavit(false);
    zmenit('');
  });
  useLayoutEffect(() => { if (!hodnota) nastavit(false); }, [hodnota]);
  return [videt, nastavit] as const;
}
