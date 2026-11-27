import { useEffect, useMemo, useState } from 'react';
import { pohledZarizeni } from '../lib/zarizeni';
import { useLive } from './useLive';
import { useOddeleni } from './useOddeleni';

/**
 * Zařízení s odvozeným stavem z živého spojení, filtrovaná vybraným oddělením.
 * `now` se obnovuje po 30 s, aby „před 5 min“ nezůstalo viset.
 */
export function usePohledy() {
  const { snapshot } = useLive();
  const { oddeleni } = useOddeleni();
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const vse = useMemo(() => (snapshot ? snapshot.zarizeni.map((d) => pohledZarizeni(d, snapshot)) : []), [snapshot]);
  const pohledy = useMemo(() => (oddeleni ? vse.filter((p) => p.device.oddeleni === oddeleni) : vse), [vse, oddeleni]);

  return { nacteno: snapshot != null, vse, pohledy, now, snapshot };
}
