import { cn } from './cn';

/** Zástupný pruh při načítání. Šířku a výšku zadejte třídami (např. h-4 w-40). */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('anim-skeleton h-4 rounded-sm bg-surface-3', className)} />;
}

/** Zástupné řádky tabulky: drží výšku, ať se stránka po načtení neposune. */
export function SkeletonRows({ rows = 5, columns = 6 }: { rows?: number; columns?: number }) {
  return (
    <div role="status" aria-label="Načítám" className="flex flex-col divide-y divide-border rounded-lg border border-border bg-surface-1">
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-6 px-4 py-3.5">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className={cn('h-3.5', c === 0 ? 'w-32' : 'w-20 max-sm:hidden')} />
          ))}
        </div>
      ))}
    </div>
  );
}
