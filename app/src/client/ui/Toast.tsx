import { Component, createContext, createRef, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import { TONE_SOFT, type Tone } from './Badge';
import { cn } from './cn';
import { useUkoncitPredaniKodu } from './predaniKodu';

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastInput {
  tone?: Tone;
  text: string;
  /** jak dlouho zůstane na obrazovce; 0 = dokud ho nikdo nezavře (výchozí 5000, s akcí Vrátit zpět 10000) */
  durationMs?: number;
  /** tlačítko v oznámení, typicky „Vrátit zpět“ */
  action?: ToastAction;
  priZavreni?: () => void;
}

interface ToastItem {
  id: number;
  tone: Tone;
  text: string;
  action?: ToastAction;
  priZavreni?: () => void;
}

interface ToastApi {
  show: (t: ToastInput) => number;
  dismiss: (id: number) => void;
  /**
   * „Vrátit zpět“ zůstane v panelu do další zprávy nebo zavření, na stránce po dobu 10 s.
   * Místo potvrzovacího okna u vratných akcí.
   */
  undo: (text: string, vratit: () => void | Promise<void>) => void;
}

const Ctx = createContext<ToastApi | null>(null);
const Aplikace = createContext<{ api: ToastApi; umistit: (el: HTMLDivElement | null) => void } | null>(null);
const ZpravaPanelu = createContext<((blokace: string) => ReactNode) | null>(null);

/** Akce z panelu musí být uvnitř jeho dialogu, kde funguje i přecházení klávesnicí. */
export function ToastPanel({ blokace = '', odeslanePole }: { blokace?: string; odeslanePole?: RefObject<HTMLInputElement> }) {
  const oznameni = useContext(ZpravaPanelu);
  const aplikace = useContext(Aplikace);
  return (
    <OznameniPanelu odeslanePole={odeslanePole}>
      {oznameni?.(blokace)}
      <div ref={aplikace?.umistit} />
    </OznameniPanelu>
  );
}

type FokusPanelu = { prvek: HTMLElement; oblast: HTMLElement; zprava: HTMLElement | null } | null;

/** Před odebráním nebo zákazem tlačítka ještě víme, kde byl fokus. Po změně už by to bylo jen body. */
class OznameniPanelu extends Component<{ children: ReactNode; odeslanePole?: RefObject<HTMLInputElement> }, unknown, FokusPanelu> {
  private misto = createRef<HTMLDivElement>();

  private zprava() {
    return this.misto.current?.querySelector<HTMLElement>('[data-zprava-panelu] p[tabindex="-1"]') ?? null;
  }

  getSnapshotBeforeUpdate(): FokusPanelu {
    const prvek = document.activeElement;
    const panel = this.misto.current?.closest('[role="dialog"]');
    if (!(prvek instanceof HTMLElement) || !panel?.contains(prvek)) return null;
    const oblast = prvek === this.props.odeslanePole?.current
      ? panel.querySelector<HTMLElement>('[data-upravy-panelu]')
      : prvek.closest<HTMLElement>('[data-upravy-panelu], [data-zprava-panelu]');
    return oblast ? { prvek, oblast, zprava: this.zprava() } : null;
  }

  componentDidUpdate(_props: unknown, _state: unknown, pred?: FokusPanelu) {
    if (!pred || (pred.prvek.isConnected && !pred.prvek.matches(':disabled'))) return;
    if (pred.prvek instanceof HTMLInputElement && !pred.prvek.isConnected) return;
    if (document.activeElement !== document.body && document.activeElement !== pred.prvek) return;
    const misto = this.misto.current;
    const panel = misto?.closest('[role="dialog"]');
    if (!misto || !panel || panel.closest('[inert]') || document.querySelector('[role="alertdialog"]')) return;

    // Při ukládání zůstává lišta úprav. Po úspěchu ji nahradí zpráva, po zavření se vracíme na záložku.
    const zprava = this.zprava();
    const cil = (pred.oblast.isConnected ? pred.oblast.querySelector<HTMLElement>('p[tabindex="-1"]') : null)
      ?? (zprava !== pred.zprava ? zprava : null)
      ?? panel.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    cil?.focus({ preventScroll: true });
    if (cil && document.activeElement === cil) cil.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  render() {
    return <div ref={this.misto} className="max-h-[30dvh] shrink-0 overflow-y-auto">{this.props.children}</div>;
  }
}

const ICON: Record<Tone, ReactNode> = {
  neutral: <Info className="h-4 w-4" />,
  accent: <Info className="h-4 w-4" />,
  info: <Info className="h-4 w-4" />,
  ok: <CheckCircle2 className="h-4 w-4" />,
  warn: <AlertTriangle className="h-4 w-4" />,
  danger: <OctagonAlert className="h-4 w-4" />,
};

const UNDO_MS = 10_000;

/** Obal aplikace: vykresluje oznámení vpravo dole (na mobilu přes celou šířku). */
export function ToastProvider({ children, pristup = '', vPanelu = false }: { children: ReactNode; pristup?: string; vPanelu?: boolean }) {
  const [cil, umistit] = useState<HTMLDivElement | null>(null);
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const relace = useMemo(() => Symbol(pristup), [pristup]);
  const platna = useRef<symbol | null>(relace);
  const lhuty = useRef(new Map<number, number>());
  // Při zámku zrušit i akce „Vrátit zpět“. Opožděné požadavky si ponechají starou funkci show.
  useLayoutEffect(() => {
    platna.current = relace;
    setItems([]);
    const casovace = lhuty.current;
    return () => {
      platna.current = null;
      casovace.forEach((timer) => window.clearTimeout(timer));
      casovace.clear();
    };
  }, [relace]);

  const dismiss = useCallback((id: number) => {
    window.clearTimeout(lhuty.current.get(id));
    lhuty.current.delete(id);
    setItems((l) => l.filter((t) => t.id !== id));
  }, []);

  const show = useCallback(
    ({ tone = 'neutral', text, durationMs, action, priZavreni }: ToastInput) => {
      if (platna.current !== relace) return 0;
      const id = nextId.current++;
      const trvani = durationMs ?? (action ? UNDO_MS : 5000);
      setItems((l) => [...(vPanelu ? [] : l.slice(-3)), { id, tone, text, action, priZavreni }]);
      if (trvani > 0) lhuty.current.set(id, window.setTimeout(() => dismiss(id), trvani));
      return id;
    },
    [dismiss, relace, vPanelu],
  );

  const undo = useCallback(
    (text: string, vratit: () => void | Promise<void>) => {
      let id = 0;
      let pouzito = false;
      id = show({
        tone: 'neutral',
        text,
        durationMs: vPanelu ? 0 : UNDO_MS,
        action: {
          label: 'Vrátit zpět',
          onClick: () => {
            if (pouzito || platna.current !== relace) return;
            pouzito = true;
            dismiss(id);
            void vratit();
          },
        },
      });
    },
    [show, dismiss, relace, vPanelu],
  );

  const api = useMemo(() => ({ show, dismiss, undo }), [show, dismiss, undo]);
  const aplikace = useMemo(() => ({ api, umistit }), [api]);
  const uvnitr = vPanelu || !!cil;
  const predani = useUkoncitPredaniKodu();

  // Čtečka nesmí během předání číst oznámení z jiné návštěvy ani za neprůhledným oknem.
  const zpravy = (blokace = '') => items.length && !predani ? (
    <div className={uvnitr ? '' : 'pointer-events-none fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:w-[26rem] md:bottom-5'}>
      {items.map((t) => (
        <div
          key={t.id}
          data-zprava-panelu={vPanelu || undefined}
          role={t.tone === 'danger' ? 'alert' : 'status'}
          className={cn(
            'pointer-events-auto w-full items-start bg-surface-1 py-2 pl-3.5 pr-1.5',
            uvnitr ? 'grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 border-t sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]'
              : 'anim-slide-in flex gap-3 rounded-lg border shadow-float',
            TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('border-')).join(' '),
          )}
        >
          <span aria-hidden className={cn('mt-2', TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('text-')).join(' '))}>{ICON[t.tone]}</span>
          <p tabIndex={vPanelu ? -1 : undefined} className="min-w-0 flex-1 py-1.5 [overflow-wrap:anywhere]">
            {t.text}
            {t.action && blokace && <span className="block text-text-muted">{blokace}</span>}
          </p>
          {t.action ? (
            <button
              type="button"
              disabled={!!blokace}
              onClick={t.action.onClick}
              className={cn(
                'inline-flex min-h-9 shrink-0 items-center rounded px-3 font-medium text-accent-ink underline underline-offset-4 enabled:hover:bg-surface-2 disabled:text-text-muted disabled:no-underline coarse:min-h-11',
                uvnitr && 'col-span-2 col-start-2 row-start-2 min-h-11 justify-self-start sm:col-span-1 sm:col-start-3 sm:row-start-1',
              )}
            >
              {t.action.label}
            </button>
          ) : null}
          <button
            type="button"
            aria-label="Zavřít oznámení"
            onClick={() => { dismiss(t.id); t.priZavreni?.(); }}
            className={cn(
              'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text coarse:h-11 coarse:w-11',
              uvnitr && 'col-start-3 row-start-1 h-11 w-11 sm:col-start-4',
            )}
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  ) : null;

  return (
    <Ctx.Provider value={api}>
      {vPanelu
        ? <ZpravaPanelu.Provider value={zpravy}>{children}</ZpravaPanelu.Provider>
        : <Aplikace.Provider value={aplikace}>{children}{cil ? createPortal(zpravy(), cil) : zpravy()}</Aplikace.Provider>}
    </Ctx.Provider>
  );
}

/** Výsledek předání nebo odpárování patří přihlášenému uživateli i po zavření či přepnutí panelu. */
export function useToast({ mimoPanel = false }: { mimoPanel?: boolean } = {}): ToastApi {
  const lokalni = useContext(Ctx);
  const aplikace = useContext(Aplikace);
  const api = mimoPanel ? aplikace?.api : lokalni;
  if (!api) throw new Error('useToast: chybí <ToastProvider>');
  return api;
}
