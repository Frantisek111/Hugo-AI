import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import { cn } from './cn';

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
  className?: string;
}

const WIDTH = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } as const;

/**
 * Modální okno nad nativním <dialog>: prohlížeč sám drží fokus uvnitř, Escape zavře,
 * pozadí je nedostupné. Klik na tmavé pozadí také zavře.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', className }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'anim-pop m-auto w-[calc(100%-2rem)] rounded-xl border border-border bg-surface-1 p-0 text-text shadow-float',
        'backdrop:bg-text/45 backdrop:backdrop-blur-[2px]',
        WIDTH[size],
        className,
      )}
    >
      {open ? (
        <div className="flex flex-col gap-4 p-6 sm:p-7">
          <div className="flex flex-col gap-1.5">
            <h2 id={titleId} className="text-xl">{title}</h2>
            {description ? <p id={descId} className="text-text-muted">{description}</p> : null}
          </div>
          {children}
          {footer ? <div className="mt-2 flex flex-wrap justify-end gap-3">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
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

/** Potvrzení akce. Fokus začíná na „Zrušit", aby nešlo omylem smazat Enterem. */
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
