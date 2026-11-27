import type { ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import { useRole } from '../hooks/useRole';
import { Card, PinForm } from '../ui';

/** Obalí část, kterou smí měnit jen technik. Sestra vidí vysvětlení a přihlášení PINem technika. */
export function TechnikBrana({ children, titulek = 'Nastavení pro technika' }: { children: ReactNode; titulek?: string }) {
  const { technik } = useRole();
  if (technik) return <>{children}</>;
  return (
    <Card padding="lg" className="flex max-w-xl flex-col gap-4">
      <div className="flex items-start gap-3">
        <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-text-muted" aria-hidden />
        <div>
          <h2 className="text-lg">{titulek}</h2>
          <p className="mt-1 text-text-muted">
            Párování medvídků, firmware, Wi-Fi, klíče, hlasy a ladění zvuku nastavuje technik. Přihlaste se jeho PINem. Běžnou práci (vydat, vrátit, najít medvídka, upozornění) to nepotřebuje.
          </p>
        </div>
      </div>
      <PinForm role="technik" potvrzeni="Přihlásit technika" onHotovo={() => undefined} />
    </Card>
  );
}
