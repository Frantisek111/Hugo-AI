import { NavLink } from 'react-router-dom';
import { Moon, Sun, Wifi, WifiOff } from 'lucide-react';
import { useLive } from '../hooks/useLive';
import { useTheme } from '../hooks/useTheme';
import { Badge, IconButton, cn } from '../ui';
import { Logo } from './Logo';
import { Zvonek } from '../alerts/Zvonek';

const NAV = [
  { to: '/', label: 'Přehled', end: true },
  { to: '/dnes', label: 'Dnes', end: false },
  { to: '/historie', label: 'Historie', end: false },
  { to: '/nastaveni', label: 'Nastavení', end: false },
];

const SPOJENI = {
  pripojeno: { text: 'Připojeno', icon: <Wifi className="h-4 w-4" />, tone: 'neutral' as const },
  pripojuji: { text: 'Připojuji…', icon: <Wifi className="h-4 w-4" />, tone: 'neutral' as const },
  odpojeno: { text: 'Spojení přerušeno', icon: <WifiOff className="h-4 w-4" />, tone: 'danger' as const },
};

export function AppHeader() {
  const { snapshot, spojeni } = useLive();
  const { tema, prepnout } = useTheme();
  const s = SPOJENI[spojeni];

  return (
    <header className="border-b border-border bg-surface-1">
      <div className="mx-auto flex max-w-page flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2 sm:px-6">
        <NavLink to="/" className="-ml-1 flex min-h-11 items-center gap-3 rounded px-1" aria-label="HUGO Centrum, přejít na přehled">
          <Logo />
          <span className="font-display text-xl font-semibold tracking-tight">HUGO Centrum</span>
        </NavLink>

        <nav aria-label="Hlavní navigace" className="order-last -mx-2 flex w-full gap-1 overflow-x-auto sm:order-none sm:mx-0 sm:w-auto">
          {NAV.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) =>
                cn(
                  'inline-flex min-h-11 items-center whitespace-nowrap rounded px-3 font-semibold sm:px-4 transition-colors duration-150',
                  isActive ? 'bg-accent-soft text-accent-ink' : 'text-text-muted hover:bg-surface-2 hover:text-text',
                )
              }
            >
              {n.label}
            </NavLink>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2">
          {snapshot?.demo ? (
            <Badge tone="warn" title="Stavy, baterie a poslední aktivita jsou ukázkové a do souborů se nezapisují.">
              Demo režim
            </Badge>
          ) : null}
          <Badge tone={s.tone} icon={s.icon} role="status" className="hidden sm:inline-flex">
            {s.text}
          </Badge>
          <Zvonek />
          <IconButton
            label={tema === 'dark' ? 'Přepnout na světlý vzhled' : 'Přepnout na tmavý vzhled'}
            icon={tema === 'dark' ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
            onClick={prepnout}
          />
        </div>
      </div>
    </header>
  );
}
