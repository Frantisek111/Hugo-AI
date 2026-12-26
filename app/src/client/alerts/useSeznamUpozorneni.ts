import { useEffect, useState } from 'react';
import type { Upozorneni } from '@shared/udalosti';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';

interface Odpoved {
  predani: string;
  seznam?: Upozorneni[];
  chyba?: string;
}

/** Historie je delší než živý přehled. Po předání se nesmí starý odkaz na rozhovor ani krátce vrátit. */
export function useSeznamUpozorneni(vsechna: Upozorneni[], seradit: (l: Upozorneni[]) => Upozorneni[]) {
  const { snapshot, spojeni } = useLive();
  const [odpoved, setOdpoved] = useState<Odpoved>();
  const [obnoveni, obnovit] = useState(0);
  const predani = JSON.stringify([
    snapshot?.zarizeni.map((d) => [d.id, snapshot.navstevy?.[d.id]?.id, d.oddeleni]),
    vsechna.filter((u) => u.predchozi).map((u) => u.id),
  ]);
  const podpis = JSON.stringify(vsechna.map((u) =>
    [u.id, u.stav, u.ponechat, u.eskalovano, u.opakovani, u.kratce, u.ikona, u.uroven]));

  useEffect(() => {
    if (spojeni !== 'pripojeno') {
      setOdpoved(undefined);
      return;
    }
    const dotaz = new AbortController();
    const limit = window.setTimeout(() => {
      dotaz.abort();
      setOdpoved({ predani, chyba: 'Načítání trvá příliš dlouho. Zkuste to znovu.' });
    }, 12_000);
    api.upozorneni(dotaz.signal).then((data) => {
      if (!dotaz.signal.aborted) setOdpoved({ predani, seznam: seradit(data) });
    }, (e: unknown) => {
      if (dotaz.signal.aborted || (e instanceof ApiChyba && (e.status === 401 || e.status === 423))) return;
      setOdpoved({ predani, chyba: e instanceof ApiChyba ? e.message : 'Upozornění se nepodařilo načíst.' });
    }).finally(() => window.clearTimeout(limit));
    return () => { dotaz.abort(); window.clearTimeout(limit); };
  }, [predani, podpis, obnoveni, seradit, spojeni]);

  const platna = spojeni === 'pripojeno' && odpoved?.predani === predani ? odpoved : undefined;
  return { seznam: platna?.seznam, chyba: platna?.chyba, nacist: () => obnovit((n) => n + 1) };
}
