import { createContext, useCallback, useContext, useMemo, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import { TONE_SOFT, type Tone } from './Badge';
import { cn } from './cn';

export interface ToastInput {
  tone?: Tone;
  text: string;
  /** jak dlouho zůstane na obrazovce; 0 = dokud ho nikdo nezavře (výchozí 5000) */
  durationMs?: number;
}

interface ToastItem extends Required<Omit<ToastInput, 'durationMs'>> {
  id: number;
}

interface ToastApi {
  show: (t: ToastInput) => void;
}

const Ctx = createContext<ToastApi | null>(null);

const ICON: Record<Tone, ReactNode> = {
  neutral: <Info className="h-5 w-5" />,
  accent: <Info className="h-5 w-5" />,
  info: <Info className="h-5 w-5" />,
  ok: <CheckCircle2 className="h-5 w-5" />,
  warn: <AlertTriangle className="h-5 w-5" />,
  danger: <OctagonAlert className="h-5 w-5" />,
};

/** Obal aplikace: vykresluje oznámení vpravo dole (na mobilu přes celou šířku). */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => setItems((l) => l.filter((t) => t.id !== id)), []);

  const show = useCallback(
    ({ tone = 'neutral', text, durationMs = 5000 }: ToastInput) => {
      const id = nextId.current++;
      setItems((l) => [...l.slice(-3), { id, tone, text }]);
      if (durationMs > 0) window.setTimeout(() => dismiss(id), durationMs);
    },
    [dismiss],
  );

  const api = useMemo(() => ({ show }), [show]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-4 bottom-4 z-50 flex flex-col items-end gap-2 sm:left-auto sm:right-6 sm:bottom-6 sm:w-[26rem]">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'danger' ? 'alert' : 'status'}
            className={cn(
              'anim-slide-in pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-surface-1 py-3 pl-4 pr-2 shadow-float',
              TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('border-')).join(' '),
            )}
          >
            <span aria-hidden className={cn('mt-0.5', TONE_SOFT[t.tone].split(' ').filter((c) => c.startsWith('text-')).join(' '))}>{ICON[t.tone]}</span>
            <p className="min-w-0 flex-1 py-0.5 text-[0.95rem]">{t.text}</p>
            <button
              type="button"
              aria-label="Zavřít oznámení"
              onClick={() => dismiss(t.id)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text"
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
