import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Button } from './Button';
import { cn } from './cn';
import { useOverlay } from './overlay';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** krátký popis pod nadpisem; čte ho čtečka obrazovky */
  description?: string;
  children?: ReactNode;
  /** tlačítka dole (zarovnaná doprava); hlavní akci dej poslední */
  footer?: ReactNode;
  /** šířka obsahu: sm (24rem) | md (32rem, výchozí) | lg (44rem) */
  size?: 'sm' | 'md' | 'lg';
  /** Seznam rodin zakryjeme i při otevření. Mimovolný dotek mimo okno ho nesmí odkrýt. */
  skrytPozadi?: boolean;
  className?: string;
}

const WIDTH = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } as const;

/**
 * Modální okno. Stránka pod ním je zablokovaná (inert), Escape zavře nejhornější okno, klik na pozadí také.
 * Pozadí začíná pod červeným pruhem naléhavých upozornění (proměnná --banner-h), takže pruh zůstane stisknutelný.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', skrytPozadi = false, className }: DialogProps) {
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const descId = useId();
  useOverlay(open, onClose, panel);

  if (!open) return null;
  return createPortal(
    <div className="fixed inset-x-0 bottom-0 z-[60] overflow-y-auto" style={{ top: 'var(--banner-h, 0px)' }}>
      <div aria-hidden className={cn('fixed inset-x-0 bottom-0', skrytPozadi ? 'bg-bg' : 'bg-text/40')}
        style={{ top: 'var(--banner-h, 0px)' }} onMouseDown={skrytPozadi ? undefined : onClose} />
      <div className="relative flex min-h-full items-center justify-center p-4 pointer-events-none">
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descId : undefined}
          tabIndex={-1}
          className={cn(
            !skrytPozadi && 'anim-pop',
            'pointer-events-auto w-full rounded-lg border border-border bg-surface-1 text-text shadow-float outline-none',
            WIDTH[size],
            className,
          )}
        >
          <div className="flex flex-col gap-4 p-5 sm:p-6">
            <div className="flex min-w-0 flex-col gap-1.5 [overflow-wrap:anywhere]">
              <h2 id={titleId} className="text-lg">{title}</h2>
              {description ? <p id={descId} className="text-text-muted">{description}</p> : null}
            </div>
            {children}
            {footer ? <div className="mt-2 flex flex-wrap justify-end gap-3">{footer}</div> : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  cancelLabel?: string;
  /** červené potvrzovací tlačítko u nevratných akcí */
  danger?: boolean;
  /** probíhá akce – tlačítko ukáže kroužek */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/** Potvrzení akce. Fokus začíná na „Zrušit“, aby nešlo omylem smazat Enterem. */
export function ConfirmDialog({ open, title, text, confirmLabel, cancelLabel = 'Zrušit', danger, busy, onConfirm, onCancel }: ConfirmDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title={title}
      description={text}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} autoFocus>{cancelLabel}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>{confirmLabel}</Button>
        </>
      }
    />
  );
}
