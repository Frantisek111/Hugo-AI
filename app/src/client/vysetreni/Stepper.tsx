import { useEffect, useRef, type ReactNode } from 'react';
import { Check, Loader2 } from 'lucide-react';
import type { Krok } from '@shared/protokol';
import type { KrokCas } from '@shared/vysetreni';
import { cn } from '../ui';
import { casKroku, casSekundy, dalsiKrok, KROK_POPIS, stavKroku, type StavKroku } from './model';

export interface StepperProps {
  kroky: readonly Krok[];
  /** krok, který právě platí (z medvídka nebo serveru) */
  aktualni: Krok | null;
  osa: readonly KrokCas[];
  /** krok, který jsme právě odeslali a ještě nepřišlo potvrzení z medvídka */
  odesilam?: Krok | null;
  /** klik na krok = příkaz faze */
  onKrok: (krok: Krok) => void;
  zakazano?: boolean;
  /** m = panel u dítěte, xl = prezentace na projektoru */
  velikost?: 'm' | 'xl';
  /** malý text pod aktuálním krokem: co Hugo právě dělá */
  podAktualnim?: ReactNode;
  /** mezerník = další krok. Jen jeden stepper na stránce smí mít zapnuto. */
  mezernik?: boolean;
  ariaLabel?: string;
}

const STAV_TRIDY: Record<StavKroku, string> = {
  hotovo: 'border-border bg-surface-2 text-text-muted hover:bg-surface-3',
  aktualni: 'border-accent bg-accent-soft text-accent-ink',
  dalsi: 'border-transparent bg-accent text-accent-fg hover:bg-accent-hover',
  cekajici: 'border-border-strong bg-surface-1 text-text hover:bg-surface-2',
};

/** Mezerník nesmí dvakrát přeskočit krok, když ho sestra drží nebo ťukne dvakrát. */
const PRODLEVA_MEZERNIKU_MS = 500;

function jeNaTele(t: EventTarget | null): boolean {
  return t === document.body || t === document.documentElement || t === null;
}

/** Průvodce vyšetřením: velká tlačítka v řadě, hotové kroky odškrtnuté, další krok je hlavní tlačítko. */
export function Stepper({ kroky, aktualni, osa, odesilam = null, onKrok, zakazano = false, velikost = 'm', podAktualnim, mezernik = false, ariaLabel = 'Kroky vyšetření' }: StepperProps) {
  const koren = useRef<HTMLOListElement>(null);
  const tlacitka = useRef(new Map<Krok, HTMLButtonElement>());
  const posledniMezernik = useRef(0);
  const dalsi = dalsiKrok(kroky, aktualni);
  const xl = velikost === 'xl';

  const stav = useRef({ dalsi, zakazano, odesilam, onKrok });
  stav.current = { dalsi, zakazano, odesilam, onKrok };

  // Po kliknutí se fokus přesune na další krok: mezerník nebo Enter pak posune vyšetření dál, nikdy neopakuje krok, který právě běží.
  useEffect(() => {
    const el = koren.current;
    if (!el || !el.contains(document.activeElement)) return;
    const cil = dalsiKrok(kroky, aktualni);
    (cil ? tlacitka.current.get(cil) : null)?.focus({ preventScroll: true });
  }, [aktualni, kroky]);

  useEffect(() => {
    if (!mezernik) return;
    const jeMezernik = (e: KeyboardEvent) => e.key === ' ' || e.code === 'Space';
    /** Mezerník bere stepper jen na prázdné stránce nebo uvnitř sebe. Jinde (pole, jiné tlačítko, okno) dělá, co dělá obvykle. */
    const patriSteperu = (e: KeyboardEvent) => {
      const el = koren.current;
      if (!el || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false;
      if (document.querySelector('[role="alertdialog"], dialog[open]')) return false;
      if (el.closest('[inert]')) return false;
      return jeNaTele(e.target) || el.contains(e.target as Node);
    };
    const onDown = (e: KeyboardEvent) => {
      if (!jeMezernik(e) || !patriSteperu(e)) return;
      e.preventDefault();
      if (e.repeat) return;
      const { dalsi: cil, zakazano: z, odesilam: o, onKrok: poslat } = stav.current;
      const ted = Date.now();
      if (!cil || z || o || ted - posledniMezernik.current < PRODLEVA_MEZERNIKU_MS) return;
      posledniMezernik.current = ted;
      poslat(cil);
    };
    // Tlačítko se na mezerník aktivuje až při puštění klávesy; bez tohohle by krok běžel dvakrát.
    const onUp = (e: KeyboardEvent) => {
      if (jeMezernik(e) && patriSteperu(e)) e.preventDefault();
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [mezernik]);

  return (
    <div data-hugo-vysetreni={!xl && aktualni !== kroky.at(-1) ? '' : undefined} className={cn('flex flex-col', xl ? 'gap-5' : 'gap-3')}>
    <ol ref={koren} aria-label={ariaLabel} className={cn('m-0 list-none p-0', xl ? 'flex flex-wrap gap-4' : 'grid grid-cols-[repeat(auto-fit,minmax(min(100%,11.5rem),1fr))] gap-2')}>
      {kroky.map((krok, i) => {
        const s = stavKroku(kroky, krok, aktualni);
        const cekam = odesilam === krok;
        const cas = casSekundy(casKroku(osa, krok));
        const jeAktualni = s === 'aktualni' || (s === 'hotovo' && aktualni === krok);
        return (
          <li key={krok} className={cn('min-w-0', xl && 'flex-1 basis-56')}>
            <button
              type="button"
              ref={(el) => {
                if (el) tlacitka.current.set(krok, el);
                else tlacitka.current.delete(krok);
              }}
              disabled={zakazano}
              aria-disabled={odesilam != null || undefined}
              aria-current={jeAktualni ? 'step' : undefined}
              aria-busy={cekam || undefined}
              // Při čekání zachováme fokus. Kliknutí ani klávesová zkratka další krok neodešlou.
              onClick={() => { if (aktualni !== krok && odesilam == null) onKrok(krok); }}
              className={cn(
                'flex w-full justify-between rounded border-2 text-left font-semibold transition-colors duration-150',
                'disabled:cursor-not-allowed disabled:opacity-60 aria-disabled:cursor-wait',
                xl ? 'min-h-40 flex-col items-start gap-2 p-6 text-4xl'
                  : 'h-full min-h-11 flex-wrap items-center gap-x-2 gap-y-1 px-2.5 py-2 text-base sm:min-h-[5rem] sm:flex-col sm:items-start sm:p-3',
                cekam ? 'border-warn bg-warn/15 text-warn-ink'
                  : odesilam && s === 'dalsi' ? 'border-border bg-surface-1 text-text-muted' : STAV_TRIDY[s],
              )}
            >
              <span className="flex min-w-0 max-w-full items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'inline-flex shrink-0 items-center justify-center border-2 border-current font-semibold',
                    xl ? 'rounded-full' : 'rounded',
                    xl ? 'h-12 w-12 text-2xl' : 'h-7 w-7 text-sm',
                  )}
                >
                  {cekam ? <Loader2 className={cn('animate-spin', xl ? 'h-7 w-7' : 'h-4 w-4')} /> : s === 'hotovo' ? <Check className={xl ? 'h-7 w-7' : 'h-4 w-4'} /> : i + 1}
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{KROK_POPIS[krok]}</span>
              </span>
              <span className={cn('num max-w-full font-normal [overflow-wrap:anywhere]', xl ? 'text-2xl' : 'text-sm')}>
                {cekam ? 'Čekám…' : !xl && s === 'aktualni' ? 'Právě probíhá' : !xl && s === 'dalsi' ? 'Další krok' : cas || (s === 'dalsi' ? 'Další' : '')}
                <span className="sr-only">
                  {s === 'hotovo' && !jeAktualni ? ', hotovo' : xl && jeAktualni ? ', právě probíhá' : xl && s === 'dalsi' ? ', další krok' : ''}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
    {podAktualnim && aktualni ? (
      <div className={cn('min-w-0 break-words text-text-muted', xl ? 'text-3xl' : 'rounded border border-border bg-surface-2 px-3 py-2 text-sm')}>
        {xl && <><span className="font-semibold text-text">{KROK_POPIS[aktualni]}:</span>{' '}</>}{podAktualnim}
      </div>
    ) : null}
    </div>
  );
}
