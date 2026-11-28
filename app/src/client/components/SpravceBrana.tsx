import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useRole } from '../hooks/useRole';
import { Card } from '../ui';

/**
 * Obalí část, kterou smí měnit jen správce. Sestře ukáže vysvětlení; žádné přihlašování tady není,
 * oprávnění plyne z účtu a server ho kontroluje u každého volání.
 */
export function SpravceBrana({ children, titulek = 'Jen pro správce' }: { children: ReactNode; titulek?: string }) {
  const { spravce } = useRole();
  if (spravce) return <>{children}</>;
  return (
    <Card padding="lg" className="flex max-w-xl items-start gap-3">
      <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-text-muted" aria-hidden />
      <div>
        <h3 className="text-base">{titulek}</h3>
        <p className="mt-1 text-text-muted">
          Párování medvídků, firmware, Wi-Fi, klíče, hlasy, model AI a uživatele spravuje správce. Potřebujete-li změnu, obraťte se na něj.
        </p>
      </div>
    </Card>
  );
}
