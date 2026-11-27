import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { IconButton } from './IconButton';
import { cn } from './cn';

export interface SidePanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** druhý řádek pod nadpisem, např. místnost a oddělení */
  subtitle?: ReactNode;
  children: ReactNode;
  /** lepivá spodní lišta s hlavními akcemi */
  footer?: ReactNode;
  /** šířka: md (28rem) | lg (36rem, výchozí) */
  size?: 'md' | 'lg';
  className?: string;
}

const WIDTH = { md: 'sm:max-w-md', lg: 'sm:max-w-xl' } as const;

/**
 * Pravý boční panel nad seznamem, aby sestra neztratila kontext. Nativní <dialog>: fokus zůstává uvnitř,
 * Escape a klik mimo ho zavřou. Kdo je otevřený, drží volající (typicky v adrese: ?zarizeni=id).
 */
export function SidePanel({ open, onClose, title, subtitle, children, footer, size = 'lg', className }: SidePanelProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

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
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onMouseDown={(e) => {
        if (e.target === ref.current) onClose();
      }}
      className={cn(
        'anim-drawer fixed inset-y-0 left-auto right-0 m-0 h-dvh max-h-none w-full max-w-none overflow-hidden border-l border-border bg-surface-1 p-0 text-text shadow-float',
        'backdrop:bg-text/25',
        WIDTH[size],
        className,
      )}
    >
      {open ? (
        <div className="flex h-full flex-col">
          <header className="flex items-start justify-between gap-3 border-b border-border px-5 py-4">
            <div className="min-w-0">
              <h2 id={titleId} className="truncate text-lg">{title}</h2>
              {subtitle ? <div className="mt-0.5 text-text-muted">{subtitle}</div> : null}
            </div>
            <IconButton label="Zavřít panel (Esc)" icon={<X className="h-4 w-4" />} onClick={onClose} className="-mr-2 -mt-1" />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <footer className="flex flex-wrap items-center justify-end gap-3 border-t border-border bg-surface-1 px-5 py-3">{footer}</footer> : null}
        </div>
      ) : null}
    </dialog>
  );
}
