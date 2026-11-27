import type { ReactNode } from 'react';
import { cn } from './cn';

export interface PageHeaderProps {
  title: string;
  /** jedna věta pod nadpisem */
  description?: string;
  /** tlačítka vpravo */
  actions?: ReactNode;
  className?: string;
}

/** Nadpis stránky: serifový h1, popis, vpravo akce. Na úzkém displeji se akce zalomí pod text. */
export function PageHeader({ title, description, actions, className }: PageHeaderProps) {
  return (
    <div className={cn('flex flex-wrap items-end justify-between gap-x-6 gap-y-4', className)}>
      <div className="min-w-0 max-w-2xl">
        <h1 className="text-3xl sm:text-4xl">{title}</h1>
        {description ? <p className="mt-2 text-text-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-3">{actions}</div> : null}
    </div>
  );
}
