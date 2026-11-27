import { forwardRef, type InputHTMLAttributes, type ReactNode } from 'react';
import { CONTROL_BASE, controlBorder, useFieldCtx } from './Field';
import { cn } from './cn';

export interface TextInputProps extends InputHTMLAttributes<HTMLInputElement> {
  /** přepíše stav z <Field> */
  invalid?: boolean;
  /** text nebo ikona za vstupem uvnitř rámečku, např. jednotka */
  suffix?: ReactNode;
}

export const TextInput = forwardRef<HTMLInputElement, TextInputProps>(function TextInput(
  { invalid, suffix, className, id, type = 'text', ...rest },
  ref,
) {
  const f = useFieldCtx();
  const bad = invalid ?? f?.invalid ?? false;
  return (
    <div className="relative">
      <input
        ref={ref}
        id={id ?? f?.id}
        type={type}
        aria-invalid={bad || undefined}
        aria-describedby={rest['aria-describedby'] ?? f?.describedBy}
        className={cn(CONTROL_BASE, controlBorder(bad), suffix ? 'pr-12' : '', className)}
        {...rest}
      />
      {suffix ? (
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-sm text-text-muted">{suffix}</span>
      ) : null}
    </div>
  );
});
