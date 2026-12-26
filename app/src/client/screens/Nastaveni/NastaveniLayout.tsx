import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useRole } from '../../hooks/useRole';
import { PageHeader, Select, cn } from '../../ui';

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
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const vybrany = ODKAZY.find(({ to, end }) => pathname === to || (!end && pathname.startsWith(to + '/')));
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Nastavení"
        description={spravce ? undefined : 'Oznámení můžete nastavit na tomto počítači. Ostatní nastavení má na starosti správce.'}
      />
      {spravce ? (
        <nav aria-label="Části nastavení" className="-mb-2">
          <Select
            ariaLabel="Část nastavení"
            className="w-full lg:hidden"
            options={ODKAZY.map(({ to, label }) => ({ value: to, label }))}
            value={vybrany?.to ?? ODKAZY[0].to}
            onChange={(to) => navigate(to)}
          />
          <div className="hidden flex-wrap gap-1 shadow-[inset_0_-1px_0_rgb(var(--border))] lg:flex">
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
          </div>
        </nav>
      ) : null}
      <Outlet />
    </div>
  );
}
