import { useEffect, useState } from 'react';
import type { Navsteva } from '@shared/vysetreni';
import { api } from '../api';
import { useOddeleni } from './useOddeleni';

const INTERVAL_MS = 15_000;

/** Kolik návštěv čeká na vydání medvídka (jen vybrané oddělení, prázdné = všechna moje). */
export function pocetCekajicich(navstevy: readonly Navsteva[], oddeleni: string): number {
  return navstevy.filter((n) => n.stav === 'ceka' && (!oddeleni || n.oddeleni === oddeleni)).length;
}

/**
 * Počet čekajících návštěv pro odznak v menu. Ptá se serveru (GET /api/navstevy?stav=ceka) každých 15 s,
 * jen když je karta vidět; po návratu na kartu hned. Chyba sítě počet nemaže, zkusí to příště.
 */
export function useCekajiciNavstevy(): number {
  const { oddeleni } = useOddeleni();
  const [navstevy, setNavstevy] = useState<Navsteva[]>([]);

  useEffect(() => {
    let ziva = true;
    let bezi = false;
    async function nacti() {
      if (bezi || document.hidden) return;
      bezi = true;
      try {
        const data = await api.navstevy.seznam('ceka');
        if (ziva) setNavstevy(data);
      } catch {
        /* odznak počká na další pokus */
      } finally {
        bezi = false;
      }
    }
    void nacti();
    const casovac = window.setInterval(() => void nacti(), INTERVAL_MS);
    const viditelnost = () => { if (!document.hidden) void nacti(); };
    document.addEventListener('visibilitychange', viditelnost);
    return () => {
      ziva = false;
      window.clearInterval(casovac);
      document.removeEventListener('visibilitychange', viditelnost);
    };
  }, []);

  return pocetCekajicich(navstevy, oddeleni);
}
