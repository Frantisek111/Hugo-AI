import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import { TONE_SOFT, type Tone } from './Badge';
import { cn } from './cn';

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
}

interface ToastItem {
  id: number;
  tone: Tone;
  text: string;
  action?: ToastAction;
}

interface ToastApi {
  show: (t: ToastInput) => number;
  dismiss: (id: number) => void;
  /**
   * Akce s možností vrácení: provede se hned, oznámení nabídne „Vrátit zpět“ po dobu 10 s.
   * Místo potvrzovacího okna u vratných akcí.
   */
  undo: (text: string, vratit: () => void | Promise<void>) => void;
}

const Ctx = createContext<ToastApi | null>(null);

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
export function ToastProvider({ children, pristup = '' }: { children: ReactNode; pristup?: string }) {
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
    ({ tone = 'neutral', text, durationMs, action }: ToastInput) => {
      if (platna.current !== relace) return 0;
      const id = nextId.current++;
      const trvani = durationMs ?? (action ? UNDO_MS : 5000);
      setItems((l) => [...l.slice(-3), { id, tone, text, action }]);
      if (trvani > 0) lhuty.current.set(id, window.setTimeout(() => dismiss(id), trvani));
      return id;
    },
    [dismiss, relace],
  );

  const undo = useCallback(
    (text: string, vratit: () => void | Promise<void>) => {
      let id = 0;
      id = show({
        tone: 'neutral',
        text,
        durationMs: UNDO_MS,
        action: {
          label: 'Vrátit zpět',
          onClick: () => {
            dismiss(id);
            void vratit();
          },
        },
      });
    },
    [show, dismiss],
  );

  const api = useMemo(() => ({ show, dismiss, undo }), [show, dismiss, undo]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 flex flex-col items-end gap-2 sm:left-auto sm:right-5 sm:w-[26rem] md:bottom-5">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'danger' ? 'alert' : 'status'}
            className={cn(
              'anim-slide-in pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-surface-1 py-2 pl-3.5 pr-1.5 shadow-float',
              TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('border-')).join(' '),
            )}
          >
            <span aria-hidden className={cn('mt-2', TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('text-')).join(' '))}>{ICON[t.tone]}</span>
            <p className="min-w-0 flex-1 py-1.5 [overflow-wrap:anywhere]">{t.text}</p>
            {t.action ? (
              <button
                type="button"
                onClick={t.action.onClick}
                className="inline-flex min-h-9 shrink-0 items-center rounded px-3 font-medium text-accent-ink underline underline-offset-4 hover:bg-surface-2 coarse:min-h-11"
              >
                {t.action.label}
              </button>
            ) : null}
            <button
              type="button"
              aria-label="Zavřít oznámení"
              onClick={() => dismiss(t.id)}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text coarse:h-11 coarse:w-11"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export function useToast(): ToastApi {
  const api = useContext(Ctx);
  if (!api) throw new Error('useToast: chybí <ToastProvider>');
  return api;
}
