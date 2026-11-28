import { useState, type ReactNode } from 'react';
import { NavLink } from 'react-router-dom';
import { Bell, CalendarDays, Cpu, History, LayoutDashboard, LockKeyhole, LogOut, Moon, Settings, Sun, Volume2, VolumeX } from 'lucide-react';
import { relace } from '../api';
import { useAlerts } from '../alerts/AlertsProvider';
import { useZtlumeni } from '../alerts/ztlumeni';
import { useLive } from '../hooks/useLive';
import { useOddeleni } from '../hooks/useOddeleni';
import { useRole } from '../hooks/useRole';
import { useTheme } from '../hooks/useTheme';
import { Button, Dialog, IconButton, PinForm, Select, StatusDot, cn } from '../ui';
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

/** V úzkém bočním panelu (pod 900 px) jen ikona; v horní liště na malém displeji s textem. */
function RoleTlacitko({ kompaktni }: { kompaktni?: boolean }) {
  const { technik, jmeno } = useRole();
  const [dialog, setDialog] = useState(false);
  return (
    <>
      {technik ? (
        <Button variant="ghost" icon={<LogOut className="h-4 w-4" />} onClick={() => relace.set(null)} title={jmeno ? `Přihlášen: ${jmeno}` : 'Odhlásit technika'} className={kompaktni ? 'max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:px-0' : undefined}>
          <span className={kompaktni ? 'max-[899px]:sr-only' : undefined}>Odhlásit technika</span>
        </Button>
      ) : (
        <Button variant="ghost" icon={<LockKeyhole className="h-4 w-4" />} onClick={() => setDialog(true)} title="Přihlásit technika" className={kompaktni ? 'max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:px-0' : undefined}>
          <span className={kompaktni ? 'max-[899px]:sr-only' : undefined}>Technik</span>
        </Button>
      )}
      <Dialog
        open={dialog}
        onClose={() => setDialog(false)}
        title="Přihlášení technika"
        description="Technik nastavuje Wi-Fi, klíče, párování, firmware a ladění zvuku. Sestra tohle nepotřebuje."
        size="sm"
      >
        <PinForm role="technik" potvrzeni="Přihlásit technika" onHotovo={() => setDialog(false)} />
      </Dialog>
    </>
  );
}

/** Rám aplikace: levé menu, horní lišta (oddělení, server, počet upozornění, role, vzhled) a obsah. */
export function AppShell({ children }: { children: ReactNode }) {
  const { snapshot, spojeni } = useLive();
  const { nova, nalehave, zvukZapnut } = useAlerts();
  const zt = useZtlumeni();
  const { oddeleni, nastavit } = useOddeleni();
  const { tema, prepnout } = useTheme();
  const s = SPOJENI[spojeni];
  const oddeleniMoznosti = (snapshot?.nastaveni.oddeleni ?? []).map((o) => ({ value: o, label: o }));

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-4 border-r border-border bg-surface-1 px-3 py-4 md:flex max-[899px]:w-16 max-[899px]:px-2" aria-label="Postranní lišta">
        <NavLink to="/" className="flex min-h-9 items-center gap-2.5 rounded px-2 coarse:min-h-11 max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:justify-center max-[899px]:px-0" aria-label="HUGO Centrum, přejít na přehled" title="HUGO Centrum">
          <Logo />
          <span className="text-base font-medium tracking-tight max-[899px]:hidden">HUGO Centrum</span>
        </NavLink>
        <Menu />
        <div className="mt-auto flex flex-col gap-1">
          <RoleTlacitko kompaktni />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-surface-1">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 sm:px-6">
            <NavLink to="/" className="flex items-center gap-2 md:hidden" aria-label="HUGO Centrum">
              <Logo />
              <span className="font-medium">HUGO Centrum</span>
            </NavLink>
            <div className="w-56 max-w-full max-md:order-last max-md:w-full md:order-none">
              <Select ariaLabel="Oddělení" value={oddeleni} onChange={nastavit} options={oddeleniMoznosti} placeholder="Všechna oddělení" />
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
                  nalehave.length > 0 ? 'text-danger-ink' : nova.length > 0 ? 'text-warn-ink' : 'text-text-muted',
                )}
                aria-label={nova.length === 0 ? 'Upozornění, žádná nepřevzatá' : `Upozornění, ${nova.length} nepřevzatých`}
              >
                <Bell className="h-4 w-4" aria-hidden />
                <span className="num">{nova.length}</span>
              </NavLink>
              {zvukZapnut ? (
                zt.ztlumeno ? (
                  <Button variant="ghost" icon={<VolumeX className="h-4 w-4" />} onClick={zt.zapnout} title="Zapnout zvuk upozornění na tomto počítači">
                    <span className="max-sm:sr-only">Zvuk ztlumen do {zt.text}</span>
                    <span className="font-semibold underline underline-offset-2 max-sm:sr-only">Zapnout</span>
                  </Button>
                ) : (
                  <Button variant="ghost" icon={<Volume2 className="h-4 w-4" />} onClick={() => zt.ztlumit()} title="Ztlumit zvuk upozornění na tomto počítači na 15 minut">
                    <span className="max-sm:sr-only">Ztlumit na 15 min</span>
                  </Button>
                )
              ) : null}
              <div className="md:hidden"><RoleTlacitko /></div>
              <IconButton
                label={tema === 'dark' ? 'Přepnout na světlý vzhled' : 'Přepnout na tmavý vzhled'}
                icon={tema === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                onClick={prepnout}
              />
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
