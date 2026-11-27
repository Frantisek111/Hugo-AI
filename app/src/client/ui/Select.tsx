import { ChevronDown } from 'lucide-react';
import { CONTROL_BASE, controlBorder, useFieldCtx } from './Field';
import { cn } from './cn';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  /** text prázdné volby na začátku (např. „Všechna oddělení"); bez něj se neukáže */
  placeholder?: string;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  ariaLabel?: string;
  className?: string;
}

/** Nativní výběr (na tabletu otevře systémový výběr), jen vzhledově sladěný. */
export function Select({ value, onChange, options, placeholder, invalid, disabled, id, ariaLabel, className }: SelectProps) {
  const f = useFieldCtx();
  const bad = invalid ?? f?.invalid ?? false;
  return (
    <div className={cn('relative', className)}>
      <select
        id={id ?? f?.id}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={bad || undefined}
        aria-describedby={f?.describedBy}
        onChange={(e) => onChange(e.target.value)}
        className={cn(CONTROL_BASE, controlBorder(bad), 'appearance-none pr-10')}
      >
        {placeholder != null ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>
        ))}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
    </div>
  );
}
