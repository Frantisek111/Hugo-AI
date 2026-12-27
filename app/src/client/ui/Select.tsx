import { ChevronDown } from 'lucide-react';
import { CONTROL_BASE, controlBorder, useFieldCtx } from './Field';
import { cn } from './cn';

export interface SelectOption {
  value: string;
  label: string;
  /** Pokud část volby už ukazujeme vedle pole (např. živý stav), neopakujeme ji v něm. */
  selectedLabel?: string;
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

/** Název zalomíme i na úzkém displeji. Fokus, klávesy i nabídku obsluhuje nativní select. */
export function Select({ value, onChange, options, placeholder, invalid, disabled, id, ariaLabel, className }: SelectProps) {
  const f = useFieldCtx();
  const bad = invalid ?? f?.invalid ?? false;
  const volba = options.find((o) => o.value === value);
  const vybrane = volba?.selectedLabel ?? volba?.label ?? placeholder;
  return (
    <div className={cn('relative min-w-0', className)}>
      <select
        id={id ?? f?.id}
        value={value}
        disabled={disabled}
        aria-label={ariaLabel}
        aria-invalid={bad || undefined}
        aria-describedby={f?.describedBy}
        onChange={(e) => onChange(e.target.value)}
        className={vybrane != null ? 'peer absolute inset-0 h-full w-full opacity-0 disabled:cursor-not-allowed'
          : cn(CONTROL_BASE, controlBorder(bad), 'appearance-none pr-10')}
      >
        {placeholder != null ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>{o.label}</option>
        ))}
      </select>
      {vybrane != null && (
        <span aria-hidden className={cn(CONTROL_BASE, controlBorder(bad),
          'pointer-events-none flex items-center py-1.5 pr-10 [overflow-wrap:anywhere] peer-disabled:bg-surface-2 peer-disabled:opacity-60',
          !bad && !disabled && 'peer-hover:border-text-muted',
          'peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring')}>
          {vybrane}
        </span>
      )}
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" aria-hidden />
    </div>
  );
}
