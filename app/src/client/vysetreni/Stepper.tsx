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
  const zobrazeny = odesilam ?? aktualni;
  const dalsi = dalsiKrok(kroky, zobrazeny);
  const xl = velikost === 'xl';

  const stav = useRef({ dalsi, zakazano, odesilam, onKrok });
  stav.current = { dalsi, zakazano, odesilam, onKrok };

  // Po kliknutí se fokus přesune na další krok: mezerník nebo Enter pak posune vyšetření dál, nikdy neopakuje krok, který právě běží.
  useEffect(() => {
    const el = koren.current;
    if (!el || !el.contains(document.activeElement)) return;
    const cil = dalsiKrok(kroky, zobrazeny);
    (cil ? tlacitka.current.get(cil) : null)?.focus({ preventScroll: true });
  }, [zobrazeny, kroky]);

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
    <ol ref={koren} aria-label={ariaLabel} className={cn('m-0 flex list-none flex-wrap p-0', xl ? 'gap-4' : 'gap-2')}>
      {kroky.map((krok, i) => {
        const s = stavKroku(kroky, krok, zobrazeny);
        const cekam = odesilam === krok;
        const cas = casSekundy(casKroku(osa, krok));
        const jeAktualni = s === 'aktualni' || (s === 'hotovo' && zobrazeny === krok);
        return (
          <li key={krok} className={cn('min-w-0 flex-1', xl ? 'basis-56' : 'basis-full min-[400px]:basis-36')}>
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
              // během odesílání zůstává tlačítko stisknutelné jen naoko: fokus se tak neztratí, ale druhý příkaz neodejde
              onClick={() => { if (zobrazeny !== krok && odesilam == null) onKrok(krok); }}
              className={cn(
                'flex w-full flex-col items-start justify-between gap-2 rounded border-2 text-left font-semibold transition-colors duration-150',
                'disabled:cursor-not-allowed disabled:opacity-60',
                xl ? 'min-h-40 p-6 text-4xl' : 'min-h-12 p-3 text-base min-[400px]:min-h-20 min-[400px]:text-lg coarse:min-[400px]:min-h-24',
                STAV_TRIDY[s],
              )}
            >
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={cn(
                    'inline-flex shrink-0 items-center justify-center rounded-full border-2 border-current font-semibold',
                    xl ? 'h-12 w-12 text-2xl' : 'h-7 w-7 text-sm',
                  )}
                >
                  {cekam ? <Loader2 className={cn('animate-spin', xl ? 'h-7 w-7' : 'h-4 w-4')} /> : s === 'hotovo' ? <Check className={xl ? 'h-7 w-7' : 'h-4 w-4'} /> : i + 1}
                </span>
                <span>{KROK_POPIS[krok]}</span>
              </span>
              <span className={cn('num font-normal', xl ? 'text-2xl' : 'text-sm')}>
                {cekam ? 'Posílám…' : cas || (s === 'dalsi' ? (xl ? 'Další' : 'Další krok') : '')}
                <span className="sr-only">
                  {s === 'hotovo' && !jeAktualni ? ', hotovo' : jeAktualni ? ', právě probíhá' : s === 'dalsi' ? ', další krok' : ''}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ol>
    {podAktualnim && zobrazeny ? (
      <div className={cn('text-text-muted', xl ? 'text-3xl' : 'text-sm')}>
        <span className="font-semibold text-text">{KROK_POPIS[zobrazeny]}:</span> {podAktualnim}
      </div>
    ) : null}
    </div>
  );
}
