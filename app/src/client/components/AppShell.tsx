import type { ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { BarChart3, Bell, CalendarDays, Cpu, History, LayoutDashboard, MonitorPlay, Moon, Settings, Sun } from 'lucide-react';
import { useAlerts } from '../alerts/AlertsProvider';
import { useLive } from '../hooks/useLive';
import { useOddeleni } from '../hooks/useOddeleni';
import { useRole } from '../hooks/useRole';
import { useTheme } from '../hooks/useTheme';
import { UzivatelskeMenu } from '../ucty/UzivatelskeMenu';
import { IconButton, Select, StatusDot, cn } from '../ui';
import { Logo } from './Logo';

interface PolozkaMenu {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
}

const MENU: PolozkaMenu[] = [
  { to: '/', label: 'Přehled', icon: <LayoutDashboard className="h-4 w-4" />, end: true },
  { to: '/zarizeni', label: 'Zařízení', icon: <Cpu className="h-4 w-4" /> },
  { to: '/upozorneni', label: 'Upozornění', icon: <Bell className="h-4 w-4" /> },
  { to: '/dnes', label: 'Dnes', icon: <CalendarDays className="h-4 w-4" /> },
  { to: '/historie', label: 'Historie', icon: <History className="h-4 w-4" /> },
  { to: '/vysledky', label: 'Výsledky', icon: <BarChart3 className="h-4 w-4" /> },
  { to: '/prezentace', label: 'Prezentace', icon: <MonitorPlay className="h-4 w-4" /> },
  { to: '/nastaveni', label: 'Nastavení', icon: <Settings className="h-4 w-4" /> },
];

const SPOJENI = {
  pripojeno: { text: 'Server připojen', tone: 'ok' as const },
  pripojuji: { text: 'Připojuji se k serveru', tone: 'warn' as const },
  odpojeno: { text: 'Server nedostupný', tone: 'danger' as const },
};

function Menu({ vodorovne }: { vodorovne?: boolean }) {
  const { oddeleni } = useOddeleni();
  const hledani = oddeleni ? `?oddeleni=${encodeURIComponent(oddeleni)}` : '';
  return (
    <nav aria-label="Hlavní navigace" className={cn(vodorovne ? 'flex gap-1 overflow-x-auto' : 'flex flex-col gap-0.5')}>
      {MENU.map((p) => (
        <NavLink
          key={p.to}
          to={{ pathname: p.to, search: hledani }}
          end={p.end}
          title={p.label}
          className={({ isActive }) =>
            cn(
              'inline-flex min-h-9 items-center gap-2.5 whitespace-nowrap rounded px-3 font-medium transition-colors duration-150 coarse:min-h-11',
              !vodorovne && 'max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:justify-center max-[899px]:px-0',
              isActive ? 'bg-accent-soft text-accent-ink' : 'text-text-muted hover:bg-surface-2 hover:text-text',
            )
          }
        >
          {p.icon}
          <span className={vodorovne ? undefined : 'max-[899px]:sr-only'}>{p.label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

/** Rám aplikace: levé menu, horní lišta (oddělení, server, počet upozornění, role, vzhled) a obsah. */
export function AppShell({ children }: { children: ReactNode }) {
  const { snapshot, spojeni } = useLive();
  const { nova, privolani } = useAlerts();
  const { spravce, oddeleni: svojeOddeleni } = useRole();
  const { oddeleni, nastavit } = useOddeleni();
  const { tema, prepnout } = useTheme();
  const s = SPOJENI[spojeni];
  // Sestra vidí jen svoje oddělení; správce všechna
  const vsechnaOddeleni = snapshot?.nastaveni.oddeleni ?? [];
  const povolena = spravce ? vsechnaOddeleni : vsechnaOddeleni.filter((o) => svojeOddeleni.includes(o));
  const oddeleniMoznosti = povolena.map((o) => ({ value: o, label: o }));
  const jedine = !spravce && povolena.length === 1;

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-4 border-r border-border bg-surface-1 px-3 py-4 md:flex max-[899px]:w-16 max-[899px]:px-2" aria-label="Postranní lišta">
        <NavLink to="/" className="flex min-h-9 items-center gap-2.5 rounded px-2 coarse:min-h-11 max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:justify-center max-[899px]:px-0" aria-label="HUGO Centrum, přejít na přehled" title="HUGO Centrum">
          <Logo />
          <span className="text-base font-medium tracking-tight max-[899px]:hidden">HUGO Centrum</span>
        </NavLink>
        <Menu />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-surface-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
            <NavLink to="/" className="flex items-center gap-2 md:hidden" aria-label="HUGO Centrum">
              <Logo />
              <span className="font-medium">HUGO Centrum</span>
            </NavLink>
            <div className="w-56 max-w-full max-md:order-last max-md:w-full md:order-none">
              <Select ariaLabel="Oddělení" value={jedine ? povolena[0] : oddeleni} onChange={nastavit} options={oddeleniMoznosti} placeholder={jedine ? undefined : spravce ? 'Všechna oddělení' : 'Všechna moje oddělení'} disabled={jedine} />
            </div>
            <div className="ml-auto flex items-center gap-1">
              <span role="status" className="mr-2 hidden items-center sm:inline-flex">
                <StatusDot tone={s.tone} text={s.text} />
              </span>
              <span role="status" className="inline-flex h-9 items-center sm:hidden" title={s.text}>
                <StatusDot tone={s.tone} />
                <span className="sr-only">{s.text}</span>
              </span>
              <NavLink
                to="/upozorneni"
                className={cn(
                  'inline-flex min-h-9 items-center gap-2 rounded px-3 font-medium transition-colors duration-150 hover:bg-surface-2 coarse:min-h-11',
                  privolani.length > 0 ? 'text-danger-ink' : nova.length > 0 ? 'text-warn-ink' : 'text-text-muted',
                )}
                aria-label={nova.length === 0 ? 'Upozornění, nic nečeká' : `Upozornění, ${nova.length} čeká`}
              >
                <Bell className="h-4 w-4" aria-hidden />
                <span className="num">{nova.length}</span>
              </NavLink>
              <IconButton
                label={tema === 'dark' ? 'Přepnout na světlý vzhled' : 'Přepnout na tmavý vzhled'}
                icon={tema === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                onClick={prepnout}
              />
              <UzivatelskeMenu />
            </div>
          </div>
          <div className="border-t border-border px-3 py-1 md:hidden">
            <Menu vodorovne />
          </div>
        </header>
        <main id="obsah" tabIndex={-1} className="mx-auto flex w-full max-w-page flex-col gap-5 px-4 pb-20 pt-6 outline-none sm:px-6">
          {children}
        </main>
      </div>
    </div>
  );
}
