import { useFieldCtx } from './Field';
import { cn } from './cn';
import type { CSSProperties } from 'react';

export interface SliderProps {
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  /** text pro čtečku obrazovky, např. „75 %"; výchozí je samo číslo */
  valueText?: string;
  disabled?: boolean;
  id?: string;
  /** když není uvnitř <Field>, je potřeba popisek */
  ariaLabel?: string;
  className?: string;
}

/** Posuvník s velkým palcem (≥ 28 px) a výškou 44 px, vyplněná část v barvě akcentu. */
export function Slider({ value, onChange, min, max, step = 1, valueText, disabled, id, ariaLabel, className }: SliderProps) {
  const f = useFieldCtx();
  const pct = max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0;
  return (
    <input
      type="range"
      id={id ?? f?.id}
      className={cn('hugo-range', className)}
      style={{ '--fill': `${pct}%` } as CSSProperties}
      min={min}
      max={max}
      step={step}
      value={value}
      disabled={disabled}
      aria-label={ariaLabel}
      aria-valuetext={valueText}
      aria-describedby={f?.describedBy}
      onChange={(e) => onChange(Number(e.target.value))}
    />
  );
}
