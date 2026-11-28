import type { RoleUctu } from '@shared/ucty';
import { useUcet } from '../ucty/ucet';

export interface RolePohled {
  role: RoleUctu;
  /** správce: párování, OTA, nastavení, uživatelé, model AI */
  spravce: boolean;
  /**
   * Starší název pro `spravce` (do fáze 4 měla aplikace „technika“ s PINem). Nová místa používejte `spravce`.
   */
  technik: boolean;
  jmeno: string | null;
  /** oddělení sestry; u správce prázdné = všechna */
  oddeleni: string[];
}

/**
 * Role přihlášeného. Aplikace je dostupná jen po přihlášení, takže role je vždy známá; než se načte stav účtu,
 * platí nejméně oprávnění (sestra).
 */
export function useRole(): RolePohled {
  const { uzivatel } = useUcet();
  const role: RoleUctu = uzivatel?.role === 'spravce' ? 'spravce' : 'sestra';
  const spravce = role === 'spravce';
  return { role, spravce, technik: spravce, jmeno: uzivatel?.jmeno ?? null, oddeleni: uzivatel?.oddeleni ?? [] };
}
