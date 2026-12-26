import { useEffect, useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { CONTROL_BASE, controlBorder, useFieldCtx } from './Field';
import { cn } from './cn';

export interface NumberInputProps {
  value: number | null;
  /** null = pole je prázdné nebo se nedá přečíst jako číslo */
  onChange: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  /** jednotka za číslem (s, ms, %, dB …) */
  unit?: string;
  /** ukáže tlačítka − a + (pro dotyk); výchozí zapnuto */
  steppers?: boolean;
  invalid?: boolean;
  disabled?: boolean;
  id?: string;
  className?: string;
}

const fmt = (n: number | null) => (n == null ? '' : String(n).replace('.', ','));

function parse(text: string): number | null {
  const t = text.trim().replace(',', '.');
  if (!/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function decimals(step: number): number {
  const s = String(step);
  return s.includes('.') ? s.split('.')[1].length : 0;
}

/**
 * Číslo s českou desetinnou čárkou. Píše se volně, hodnota se předává po každém platném čísle;
 * rozsah hlídá validace (schema), pole ho nepřepisuje, aby uživatel viděl, co zadal.
 */
export function NumberInput({ value, onChange, min, max, step = 1, unit, steppers = true, invalid, disabled, id, className }: NumberInputProps) {
  const f = useFieldCtx();
  const unitId = useId();
  const popis = [f?.describedBy, unit && unitId].filter(Boolean).join(' ') || undefined;
  const bad = invalid ?? f?.invalid ?? false;
  const [text, setText] = useState(fmt(value));

  // Změna zvenku (Výchozí, zahodit změny, živý soubor) přepíše text, ale ne uprostřed psaní stejné hodnoty.
  useEffect(() => {
    setText((cur) => (parse(cur) === value ? cur : fmt(value)));
  }, [value]);

  const bump = (dir: 1 | -1) => {
    const base = value ?? min ?? 0;
    const d = decimals(step);
    let next = Number((base + dir * step).toFixed(d));
    if (min != null) next = Math.max(min, next);
    if (max != null) next = Math.min(max, next);
    setText(fmt(next));
    onChange(next);
  };

  const atMin = min != null && value != null && value <= min;
  const atMax = max != null && value != null && value >= max;

  return (
    <div className={cn('flex items-stretch gap-2', className)}>
      {steppers ? (
        <button
          type="button"
          aria-label={f ? `Snížit hodnotu – ${f.label}` : 'Snížit hodnotu'}
          disabled={disabled || atMin}
          onClick={() => bump(-1)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded border border-border-strong bg-surface-1 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Minus className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
      <div className="relative min-w-0 flex-1">
        <input
          id={id ?? f?.id}
          type="text"
          inputMode={step < 1 || (min != null && min < 0) ? 'decimal' : 'numeric'}
          autoComplete="off"
          disabled={disabled}
          value={text}
          aria-invalid={bad || undefined}
          aria-describedby={popis}
          onChange={(e) => {
            setText(e.target.value);
            onChange(parse(e.target.value));
          }}
          onBlur={() => setText(fmt(value))}
          className={cn(CONTROL_BASE, controlBorder(bad), 'text-right tabular-nums', unit ? 'pr-12' : '')}
        />
        {unit ? <span id={unitId} className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted">{unit}</span> : null}
      </div>
      {steppers ? (
        <button
          type="button"
          aria-label={f ? `Zvýšit hodnotu – ${f.label}` : 'Zvýšit hodnotu'}
          disabled={disabled || atMax}
          onClick={() => bump(1)}
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded border border-border-strong bg-surface-1 hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
