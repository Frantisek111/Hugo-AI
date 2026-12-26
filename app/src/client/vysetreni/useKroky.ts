import { useCallback, useEffect, useState } from 'react';
import type { Krok } from '@shared/protokol';
import { api, ApiChyba } from '../api';

/** Jak dlouho čekáme, než se odeslaný krok objeví u medvídka. Pak se zobrazí to, co medvídek opravdu hlásí. */
const CEKANI_NA_POTVRZENI_MS = 6000;

export interface Kroky {
  /** krok, který jsme poslali a ještě nepotvrdil medvídek */
  odesilam: Krok | null;
  chyba: string;
  poslat: (krok: Krok) => Promise<void>;
  zrusitChybu: () => void;
}

/**
 * Odeslání kroku vyšetření. Krok se ukáže hned, ale jen jako „posílám“: skutečný stav je vždy ten,
 * který medvídek nahlásí zpět (i když krok spustilo tlačítko K2 na medvídkovi).
 */
export function useKroky(id: string, aktualni: Krok | null, navsteva: string | null): Kroky {
  const [odesilam, setOdesilam] = useState<Krok | null>(null);
  const [chyba, setChyba] = useState('');

  useEffect(() => {
    if (odesilam == null) return;
    if (aktualni === odesilam) { setOdesilam(null); return; }
    const t = window.setTimeout(() => setOdesilam(null), CEKANI_NA_POTVRZENI_MS);
    return () => window.clearTimeout(t);
  }, [odesilam, aktualni]);

  useEffect(() => {
    setOdesilam(null);
    setChyba('');
  }, [id, navsteva]);

  const poslat = useCallback(async (krok: Krok) => {
    setChyba('');
    setOdesilam(krok);
    try {
      const r = await api.faze(id, krok, navsteva);
      if (!r.ok) {
        setOdesilam(null);
        setChyba(r.zprava || 'Medvídek krok nepřijal. Zkuste to znovu.');
      }
    } catch (e) {
      setOdesilam(null);
      setChyba(e instanceof ApiChyba ? e.message : 'Krok se nepodařilo poslat. Zkuste to znovu.');
    }
  }, [id, navsteva]);

  return { odesilam, chyba, poslat, zrusitChybu: () => setChyba('') };
}
