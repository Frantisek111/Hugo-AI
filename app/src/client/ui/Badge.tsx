import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn';

export type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'danger' | 'info';

/** Třídy tónu: světlý podklad + tmavý text (AA). Sdílí Badge, Banner i Toast. */
export const TONE_SOFT: Record<Tone, string> = {
  neutral: 'bg-surface-2 text-text-muted border-border',
  accent: 'bg-accent-soft text-accent-ink border-accent/30',
  ok: 'bg-ok/15 text-ok-ink border-ok/30',
  warn: 'bg-warn/15 text-warn-ink border-warn/35',
  danger: 'bg-danger/12 text-danger-ink border-danger/35',
  info: 'bg-info/12 text-info-ink border-info/30',
};

export interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  tone?: Tone;
  icon?: ReactNode;
}

export function Badge({ tone = 'neutral', icon, className, children, ...rest }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex min-h-7 items-center gap-1.5 rounded-sm border px-2.5 text-[0.8125rem] font-semibold leading-none',
        TONE_SOFT[tone],
        className,
      )}
      {...rest}
    >
      {icon ? <span aria-hidden className="inline-flex">{icon}</span> : null}
      {children}
    </span>
  );
}
