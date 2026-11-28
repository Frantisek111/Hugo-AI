import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { cn } from './cn';
import { useOverlay } from './overlay';

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** druhý řádek pod nadpisem, např. místnost a oddělení */
  subtitle?: ReactNode;
  children: ReactNode;
  /** lepivá spodní lišta s hlavními akcemi */
  footer?: ReactNode;
  /** šířka: md (28rem) | lg (36rem, výchozí) | full (celá obrazovka, obsah vycentrovaný) */
  size?: 'md' | 'lg' | 'full';
  /** Pracovní plocha využije celou šířku a sama řídí posouvání obsahu. */
  workspace?: boolean;
  className?: string;
}

const WIDTH = { md: 'sm:max-w-md', lg: 'sm:max-w-xl', full: 'border-l-0' } as const;

/**
 * Pravý boční panel nad seznamem, aby sestra neztratila kontext. Stránka pod ním je zablokovaná,
 * Escape a klik mimo ho zavřou. Začíná pod červeným pruhem naléhavých upozornění (--banner-h),
 * takže pruh zůstává stisknutelný. Kdo je otevřený, drží volající (typicky v adrese: ?zarizeni=id).
 */
export function SidePanel({ open, onClose, title, subtitle, children, footer, size = 'lg', workspace = false, className }: SidePanelProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useOverlay(open, onClose, panel);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-[60]" style={{ top: 'var(--banner-h, 0px)' }}>
      <div aria-hidden className="absolute inset-0 bg-text/25" onMouseDown={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cn(
          'anim-drawer absolute inset-y-0 right-0 flex w-full flex-col overflow-hidden border-l border-border bg-surface-1 text-text shadow-float outline-none',
          WIDTH[size],
          className,
        )}
      >
        <header className="border-b border-border px-5 py-4">
          <div className={cn('flex items-start justify-between gap-3', size === 'full' && !workspace && 'mx-auto w-full max-w-6xl')}>
            <div className="min-w-0">
              <h2 id={titleId} className={cn('truncate', workspace ? 'text-xl font-semibold sm:text-2xl' : 'text-lg')}>{title}</h2>
              {subtitle ? <div className="mt-0.5 text-text-muted">{subtitle}</div> : null}
            </div>
            <IconButton label="Zavřít (Esc)" icon={<X className="h-4 w-4" />} onClick={onClose} className="-mr-2 -mt-1" />
          </div>
        </header>
        <div className={cn('min-h-0 flex-1', workspace ? 'flex flex-col overflow-hidden' : 'overflow-y-auto px-5 py-4')}>
          {size === 'full' && !workspace ? <div className="mx-auto w-full max-w-6xl">{children}</div> : children}
        </div>
        {footer ? (
          <footer className="border-t border-border bg-surface-1 px-5 py-3">
            <div className={cn('flex flex-wrap items-center justify-end gap-3', size === 'full' && 'mx-auto w-full max-w-6xl')}>{footer}</div>
          </footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}
