import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from 'lucide-react';
import { TONE_SOFT, type Tone } from './Badge';
import { cn } from './cn';

export interface BannerProps {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  /** tlačítko vpravo (nebo pod textem na úzkém displeji) */
  action?: ReactNode;
  /** když je zadáno, ukáže se křížek pro zavření */
  onDismiss?: () => void;
  className?: string;
}

const ICON: Record<Tone, ReactNode> = {
  neutral: <Info className="h-5 w-5" />,
  accent: <Info className="h-5 w-5" />,
  info: <Info className="h-5 w-5" />,
  ok: <CheckCircle2 className="h-5 w-5" />,
  warn: <AlertTriangle className="h-5 w-5" />,
  danger: <OctagonAlert className="h-5 w-5" />,
};

/** Trvalé upozornění v obsahu stránky (chyba souboru, výpadek spojení, soukromí). */
export function Banner({ tone = 'info', title, children, action, onDismiss, className }: BannerProps) {
  return (
    <div
      role={tone === 'danger' || tone === 'warn' ? 'alert' : 'status'}
      className={cn('flex flex-wrap items-start gap-x-3 gap-y-2 rounded-lg border px-4 py-3', TONE_SOFT[tone], className)}
    >
      <span aria-hidden className="mt-0.5 shrink-0">{ICON[tone]}</span>
      <div className="min-w-0 flex-1 basis-60">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn('text-[0.95rem]', title && 'mt-0.5')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
      {onDismiss ? (
        <button
          type="button"
          aria-label="Zavřít upozornění"
          onClick={onDismiss}
          className="-my-1 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded hover:bg-surface-1/60"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
