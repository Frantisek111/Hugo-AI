import type { ReactNode } from 'react';
import { cn } from './cn';

export interface EmptyStateProps {
  /** lucide ikona, volitelná */
  icon?: ReactNode;
  title: string;
  /** vysvětlení, co tu bude a proč je prázdno */
  text?: string;
  /** jedna užitečná akce (tlačítko) */
  action?: ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, text, action, className }: EmptyStateProps) {
  return (
    <div className={cn('flex flex-col items-center gap-2.5 rounded-lg border border-dashed border-border-strong px-6 py-10 text-center', className)}>
      {icon ? <span aria-hidden className="inline-flex h-10 w-10 items-center justify-center rounded bg-surface-2 text-text-muted">{icon}</span> : null}
      <h3 className="text-base">{title}</h3>
      {text ? <p className="max-w-md text-text-muted">{text}</p> : null}
      {action ? <div className="mt-1">{action}</div> : null}
    </div>
  );
}
