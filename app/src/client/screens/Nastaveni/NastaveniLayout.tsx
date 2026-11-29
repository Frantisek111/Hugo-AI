import { NavLink, Outlet } from 'react-router-dom';
import { useRole } from '../../hooks/useRole';
import { PageHeader, cn } from '../../ui';

const ODKAZY = [
  { to: '/nastaveni', label: 'Obecné', end: true },
  { to: '/nastaveni/uzivatele', label: 'Uživatelé', end: false },
  { to: '/nastaveni/zaznam', label: 'Záznam činností', end: false },
  { to: '/nastaveni/integrace', label: 'Integrace', end: false },
  { to: '/nastaveni/uceni', label: 'Co se Hugo naučil', end: false },
  { to: '/nastaveni/hlas', label: 'Hlas Huga', end: false },
];

/** Rám Nastavení. Správce má navíc Uživatele a Záznam činností; sestra vidí jen Obecné, takže navigaci nepotřebuje. */
export default function NastaveniLayout() {
  const { spravce } = useRole();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nastavení"
        description={spravce ? 'Oznámení na tomto počítači, párování medvídků, firmware, síť, uživatelé a záznam činností.' : 'Oznámení na tomto počítači nastaví kdokoli. Ostatní nastavení spravuje správce.'}
      />
      {spravce ? (
        <nav aria-label="Části nastavení" className="-mb-2 flex gap-1 overflow-x-auto shadow-[inset_0_-1px_0_rgb(var(--border))]">
          {ODKAZY.map((o) => (
            <NavLink
              key={o.to}
              to={o.to}
              end={o.end}
              className={({ isActive }) =>
                cn(
                  'inline-flex min-h-10 items-center whitespace-nowrap border-b-2 px-4 font-medium transition-colors duration-150 coarse:min-h-12',
                  isActive ? 'border-accent text-accent-ink' : 'border-transparent text-text-muted hover:text-text',
                )
              }
            >
              {o.label}
            </NavLink>
          ))}
        </nav>
      ) : null}
      <Outlet />
    </div>
  );
}
