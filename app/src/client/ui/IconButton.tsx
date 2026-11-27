import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { BUTTON_VARIANT, type ButtonVariant } from './Button';
import { cn } from './cn';

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  /** povinný český popisek – čte ho čtečka obrazovky a zobrazí se jako nápověda */
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
}

/** Čtvercové tlačítko jen s ikonou, 44 × 44 px. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { label, icon, variant = 'ghost', className, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded transition-colors duration-150 coarse:h-11 coarse:w-11',
        'disabled:cursor-not-allowed disabled:opacity-50',
        BUTTON_VARIANT[variant],
        className,
      )}
      {...rest}
    >
      <span aria-hidden className="inline-flex">{icon}</span>
    </button>
  );
});
