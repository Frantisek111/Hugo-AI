import { useEffect, useRef, type ReactNode } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, Bell, CalendarClock, CalendarDays, Cpu, History, LayoutDashboard, Lock, MonitorPlay, Moon, PawPrint, Settings, Sun } from 'lucide-react';
import { useAlerts } from '../alerts/AlertsProvider';
import { BEZ_ZVUKU } from '../alerts/zvuk';
import { useCekajiciNavstevy } from '../hooks/useCekajiciNavstevy';
import { BEZ_SPOJENI, useLive, vypadek } from '../hooks/useLive';
import { useOddeleni } from '../hooks/useOddeleni';
import { useRole } from '../hooks/useRole';
import { useTheme } from '../hooks/useTheme';
import { UzivatelskeMenu } from '../ucty/UzivatelskeMenu';
import { ucet } from '../ucty/ucet';
import { Banner, IconButton, Select, StatusDot, cn } from '../ui';
import { Znacka } from './Logo';

interface PolozkaMenu {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  /** jen pro správce (sestra položku nevidí) */
  jenSpravce?: boolean;
}

/** FÁZE 11: sestra má jen 4 položky; všechno ostatní je pod ⚙ a jen pro správce (nic se nemaže, jen schovává). */
const MENU: PolozkaMenu[] = [
  { to: '/', label: 'Medvídci', icon: <PawPrint className="h-4 w-4" />, end: true },
  { to: '/navstevy', label: 'Návštěvy', icon: <CalendarClock className="h-4 w-4" /> },
  { to: '/upozorneni', label: 'Upozornění', icon: <Bell className="h-4 w-4" /> },
  { to: '/vysledky', label: 'Výsledky', icon: <BarChart3 className="h-4 w-4" /> },
  // nastavení medvídků rychle po ruce; zůstává i pod ⚙
  { to: '/zarizeni', label: 'Zařízení', icon: <Cpu className="h-4 w-4" />, jenSpravce: true },
];

/** položky hlavního menu podle role: sestra 4, správce navíc Zařízení */
export function polozkyMenu(spravce: boolean): PolozkaMenu[] {
  return MENU.filter((p) => spravce || !p.jenSpravce);
}

const SPRAVA: PolozkaMenu[] = [
  { to: '/prehled', label: 'Přehled (tabulka)', icon: <LayoutDashboard className="h-4 w-4" /> },
  { to: '/dnes', label: 'Dnes', icon: <CalendarDays className="h-4 w-4" /> },
  { to: '/historie', label: 'Historie', icon: <History className="h-4 w-4" /> },
  { to: '/zarizeni', label: 'Zařízení', icon: <Cpu className="h-4 w-4" /> },
  { to: '/prezentace', label: 'Prezentace', icon: <MonitorPlay className="h-4 w-4" /> },
  { to: '/nastaveni', label: 'Nastavení', icon: <Settings className="h-4 w-4" /> },
];

const SPOJENI = {
  pripojeno: { text: 'Server připojen', kratce: 'Připojeno', tone: 'ok' as const },
  pripojuji: { text: 'Připojuji se k serveru', kratce: 'Připojuji…', tone: 'warn' as const },
  odpojeno: { text: 'Server nedostupný', kratce: 'Odpojeno', tone: 'danger' as const },
};

/** Počty u položek menu: nevyřízená upozornění (jantarová) a čekající návštěvy (neutrální). 0 = bez odznaku. */
interface PoctyMenu {
  upozorneni: number;
  navstevy: number;
}

function odznak(to: string, pocty: PoctyMenu): { pocet: number; popis: string; ton: string } | null {
  if (to === '/upozorneni' && pocty.upozorneni > 0) return { pocet: pocty.upozorneni, popis: `Upozornění, nevyřízených: ${pocty.upozorneni}`, ton: 'text-warn-ink' };
  if (to === '/navstevy' && pocty.navstevy > 0) return { pocet: pocty.navstevy, popis: `Návštěvy, čeká: ${pocty.navstevy}`, ton: 'text-text' };
  return null;
}

const pocetText = (n: number) => (n > 99 ? '99+' : n);

function Menu({ pocty, spravce }: { pocty: PoctyMenu; spravce: boolean }) {
  const { oddeleni } = useOddeleni();
  const hledani = oddeleni ? `?oddeleni=${encodeURIComponent(oddeleni)}` : '';
  return (
    <nav aria-label="Hlavní navigace" className="flex flex-col gap-0.5">
      {polozkyMenu(spravce).map((p) => {
        const o = odznak(p.to, pocty);
        return (
          <NavLink
            key={p.to}
            to={{ pathname: p.to, search: hledani }}
            end={p.end}
            title={p.label}
            aria-label={o?.popis}
            className={({ isActive }) =>
              cn(
                'inline-flex min-h-9 items-center gap-2.5 whitespace-nowrap rounded px-3 font-medium transition-colors duration-150 coarse:min-h-11',
                'max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:justify-center max-[899px]:px-0',
                isActive ? 'bg-accent-soft text-accent-ink' : 'text-text-muted hover:bg-surface-2 hover:text-text',
              )
            }
          >
            <span className="relative" aria-hidden>
              {p.icon}
              {o && (
                <span className={cn('num absolute -right-3 -top-2 hidden min-w-4 rounded-sm bg-surface-3 px-0.5 text-center text-[0.625rem] leading-4 max-[899px]:block', o.ton)}>
                  {pocetText(o.pocet)}
                </span>
              )}
            </span>
            <span className="max-[899px]:sr-only">{p.label}</span>
            {o && (
              <span aria-hidden className={cn('num ml-auto rounded-sm bg-surface-3 px-1.5 text-xs leading-5 max-[899px]:hidden', o.ton)}>{pocetText(o.pocet)}</span>
            )}
          </NavLink>
        );
      })}
    </nav>
  );
}

function MobilniMenu({ hledani, pocty, spravce }: { hledani: string; pocty: PoctyMenu; spravce: boolean }) {
  const polozky = polozkyMenu(spravce);
  const polozka = cn(
    'relative flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 rounded px-0.5 text-xs font-medium',
    polozky.length > 4 && 'max-[379px]:text-[0.75rem]',
  );
  return (
    <nav aria-label="Hlavní navigace" className={cn('fixed inset-x-0 bottom-0 z-30 grid gap-0.5',
      polozky.length > 4 ? 'grid-cols-[repeat(5,minmax(44px,auto))]' : 'grid-cols-[repeat(4,minmax(44px,auto))]',
      'border-t border-border bg-surface-1 px-1 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden')}>
      {polozky.map((p) => {
        const o = odznak(p.to, pocty);
        return (
          <NavLink key={p.to} to={{ pathname: p.to, search: hledani }} end={p.end}
            aria-label={o?.popis}
            className={({ isActive }) => cn(polozka, isActive ? 'bg-accent-soft text-accent-ink' : 'text-text-muted')}>
            <span className="relative" aria-hidden>
              {p.icon}
              {o && (
                <span className={cn('num absolute -right-4 -top-2 min-w-4 rounded-sm bg-surface-3 px-0.5 text-center text-[0.625rem] leading-4', o.ton)}>
                  {pocetText(o.pocet)}
                </span>
              )}
            </span>
            <span className="max-w-full text-center leading-tight [overflow-wrap:anywhere]">{p.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}

/** ⚙ vpravo nahoře, jen pro správce: Přehled, Dnes, Historie, Zařízení, Prezentace, Nastavení. Esc nebo klik mimo zavře. */
function SpravaMenu({ hledani }: { hledani: string }) {
  const ref = useRef<HTMLDetailsElement>(null);
  const { pathname } = useLocation();
  const android = navigator.userAgent.includes('HugoCentrumAndroid/');
  const polozky = SPRAVA.filter((p) => !android || p.to !== '/nastaveni');
  const aktivni = polozky.some((p) => pathname.startsWith(p.to));
  useEffect(() => { if (ref.current) ref.current.open = false; }, [pathname]);
  useEffect(() => {
    const venku = (e: PointerEvent) => { if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false; };
    document.addEventListener('pointerdown', venku);
    return () => document.removeEventListener('pointerdown', venku);
  }, []);
  return (
    <details ref={ref} className="relative" onKeyDown={(event) => {
      if (event.key === 'Escape' && ref.current?.open) {
        ref.current.open = false;
        ref.current.querySelector('summary')?.focus();
      }
    }}>
      <summary
        aria-label="Správa: Přehled, Dnes, Historie, Zařízení, Prezentace, Nastavení"
        title="Správa"
        className={cn(
          'inline-flex min-h-11 min-w-11 cursor-pointer list-none items-center justify-center rounded transition-colors duration-150 hover:bg-surface-2 [&::-webkit-details-marker]:hidden',
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent',
          aktivni ? 'bg-accent-soft text-accent-ink' : 'text-text-muted',
        )}
      >
        <Settings className="h-5 w-5" aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-40 mt-2 grid max-h-[calc(100dvh-6rem)] w-56 max-w-[calc(100vw-7.5rem)] gap-1 overflow-y-auto rounded-lg border border-border bg-surface-1 p-2 shadow-float">
        {polozky.map((p) => (
          <NavLink key={p.to} to={{ pathname: p.to, search: hledani }}
            className={({ isActive }) => cn('flex min-h-11 items-center gap-3 rounded px-3 font-medium', isActive ? 'bg-accent-soft text-accent-ink' : 'text-text-muted hover:bg-surface-2 hover:text-text')}>
            {p.icon}
            {p.label}
          </NavLink>
        ))}
      </div>
    </details>
  );
}

/** Rám aplikace: levé menu, horní lišta (oddělení, server, počet upozornění, role, vzhled) a obsah. */
export function AppShell({ children }: { children: ReactNode }) {
  const { snapshot, spojeni } = useLive();
  const { nova, privolani, zvuk } = useAlerts();
  const { spravce, oddeleni: svojeOddeleni } = useRole();
  const { oddeleni, nastavit } = useOddeleni();
  const { tema, prepnout } = useTheme();
  const navstevy = useCekajiciNavstevy();
  const pocty: PoctyMenu = { upozorneni: nova.length, navstevy };
  const s = SPOJENI[spojeni];
  // Sestra vidí jen svoje oddělení; správce všechna
  const vsechnaOddeleni = snapshot?.nastaveni.oddeleni ?? [];
  const povolena = spravce ? vsechnaOddeleni : vsechnaOddeleni.filter((o) => svojeOddeleni.includes(o));
  const oddeleniMoznosti = povolena.map((o) => ({ value: o, label: o }));
  // FÁZE 11: výběr oddělení jen když je z čeho vybírat (víc než jedno)
  const vyber = povolena.length > 1;
  const hledani = oddeleni ? `?oddeleni=${encodeURIComponent(oddeleni)}` : '';

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-52 shrink-0 flex-col gap-4 border-r border-border bg-surface-1 px-3 py-4 md:flex max-[899px]:w-16 max-[899px]:px-2" aria-label="Postranní lišta">
        <NavLink to="/" className="flex min-h-9 items-center gap-2.5 rounded px-2 coarse:min-h-11 max-[899px]:min-h-[44px] max-[899px]:min-w-[44px] max-[899px]:justify-center max-[899px]:px-0" aria-label="HUGO Centrum, přejít na medvídky" title="HUGO Centrum">
          <Znacka bezTextu="max-[899px]:hidden" />
        </NavLink>
        <Menu pocty={pocty} spravce={spravce} />
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-border bg-surface-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 sm:gap-x-4 sm:px-6">
            <NavLink to="/" className="flex min-h-11 flex-col items-start justify-center gap-1 md:hidden" aria-label="HUGO Centrum">
              <Znacka mobilni />
              <span className="text-xs text-text-muted min-[400px]:pl-9" role="status">
                <span className="min-[400px]:hidden">
                  <StatusDot tone={s.tone} size={6} text={s.kratce} />
                </span>
                <span className="max-[399px]:hidden"><StatusDot tone={s.tone} size={6} text={s.text} /></span>
              </span>
            </NavLink>
            {vyber && (
              <div className="w-56 max-w-full max-md:order-last max-md:w-full md:order-none md:max-[1099px]:w-48">
                <Select ariaLabel="Oddělení" value={oddeleni} onChange={nastavit} options={oddeleniMoznosti} placeholder={spravce ? 'Všechna oddělení' : 'Všechna moje oddělení'} />
              </div>
            )}
            {!vyber && povolena.length === 1 && <span className="hidden min-w-0 flex-1 font-medium [overflow-wrap:anywhere] md:block" title={povolena[0]}>{povolena[0]}</span>}
            <div className="ml-auto flex items-center gap-1">
              <span role="status" title={s.text} className="mr-2 hidden items-center gap-2 font-medium md:inline-flex">
                <StatusDot tone={s.tone} />
                <span className="max-[1099px]:sr-only">{s.text}</span>
                <span aria-hidden className="min-[1100px]:hidden">{s.kratce}</span>
              </span>
              <NavLink
                to="/upozorneni"
                className={cn(
                  'hidden min-h-9 items-center gap-2 rounded px-3 font-medium transition-colors duration-150 hover:bg-surface-2 coarse:min-h-11 min-[1100px]:inline-flex',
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
              {spravce && <SpravaMenu hledani={hledani} />}
              <IconButton
                label="Zamknout obrazovku"
                icon={<Lock className="h-4 w-4" />}
                onClick={() => { void ucet.zamknout().catch(() => { /* zůstává místně zamčeno, po připojení se zamčení zopakuje */ }); }}
              />
              <UzivatelskeMenu />
            </div>
          </div>
        </header>
        <main id="obsah" tabIndex={-1} className="mx-auto flex w-full max-w-page flex-col gap-5 px-4 pb-[calc(5rem+env(safe-area-inset-bottom))] pt-6 outline-none sm:px-6 md:pb-20">
          {vypadek({ snapshot, spojeni }) && <Banner tone="warn">{BEZ_SPOJENI}</Banner>}
          {zvuk === 'nepodporovano' && <Banner tone="warn">{BEZ_ZVUKU}</Banner>}
          {children}
        </main>
        <MobilniMenu hledani={hledani} pocty={pocty} spravce={spravce} />
      </div>
    </div>
  );
}
