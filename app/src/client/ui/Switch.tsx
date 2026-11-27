import type { ReactNode } from 'react';
import { useFieldCtx } from './Field';
import { cn } from './cn';

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** text vedle přepínače; uvnitř <Field> není potřeba (štítek dodá Field) */
  children?: ReactNode;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

/** Přepínač zapnuto/vypnuto. Celá řada včetně textu je klikací (≥ 44 px). */
export function Switch({ checked, onChange, children, disabled, id, ariaLabel, className }: SwitchProps) {
  const f = useFieldCtx();
  return (
    <button
      type="button"
      role="switch"
      id={id ?? f?.id}
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-describedby={f?.describedBy}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn('group inline-flex min-h-11 items-center gap-3 rounded text-left disabled:cursor-not-allowed disabled:opacity-50', className)}
    >
      <span
        aria-hidden
        className={cn(
          'relative inline-block h-7 w-12 shrink-0 rounded-full border transition-colors duration-150',
          checked ? 'border-accent bg-accent' : 'border-border-strong bg-surface-3',
        )}
      >
        <span
          className={cn(
            'absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-surface-1 shadow-sm transition-transform duration-150',
            checked ? 'translate-x-5' : 'translate-x-0',
          )}
        />
      </span>
      {children ? <span>{children}</span> : <span className="font-semibold">{checked ? 'Zapnuto' : 'Vypnuto'}</span>}
    </button>
  );
}
