import { useEffect, useState } from 'react';
import type { Role } from '@shared/udalosti';
import { RELACE_ZMENA, relace } from '../api';

/**
 * Role přihlášeného: bez relace je to sestra (smí vydat, vrátit, najít, vidět upozornění z banneru).
 * Technik se přihlásí PINem (TECH_PIN) a odemkne Wi-Fi, klíče, párování, firmware a ladění zvuku.
 */
export function useRole(): { role: Role; technik: boolean; jmeno: string | null } {
  const [, nova] = useState(0);
  useEffect(() => {
    const h = () => nova((v) => v + 1);
    window.addEventListener(RELACE_ZMENA, h);
    return () => window.removeEventListener(RELACE_ZMENA, h);
  }, []);
  const r = relace.get();
  const role: Role = r?.role === 'technik' ? 'technik' : 'sestra';
  return { role, technik: role === 'technik', jmeno: r?.jmeno ?? null };
}
