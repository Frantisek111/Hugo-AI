import { cn } from '../ui';

/** Pixelové srdce MAX (7 × 6 políček, růžová tečka uprostřed) podle app/brand/max-logo.png. */
const SRDCE = [
  '.PP.PP.',
  'PPPPPPP',
  'PPPTPPP',
  '.PPPPP.',
  '..PPP..',
  '...P...',
];

/** Znak MAX: jediné místo v aplikaci, kde se používá fialová a růžová značky. */
export function Logo({ className, jednobarevne }: { className?: string; jednobarevne?: boolean }) {
  return (
    <svg viewBox="0 0 7 6" aria-hidden className={cn('h-6 w-7 shrink-0', className)} shapeRendering="crispEdges">
      {SRDCE.flatMap((radek, y) =>
        [...radek].map((c, x) =>
          c === '.' ? null : (
            <rect
              key={`${x}-${y}`}
              x={x}
              y={y}
              width={1}
              height={1}
              fill={jednobarevne ? 'currentColor' : c === 'T' ? 'rgb(var(--logo-tecka))' : 'rgb(var(--logo))'}
            />
          ),
        ),
      )}
    </svg>
  );
}

/** Název aplikace se znakem: pixelové srdce, „max“ malými písmeny tučně (jako na značce) a „Centrum“. */
export function Znacka({ className, bezTextu }: { className?: string; bezTextu?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Logo />
      <span className={cn('inline-flex items-baseline gap-1.5 leading-none', bezTextu)}>
        <span className="text-lg font-extrabold tracking-tight text-text">max</span>
        <span className="text-base font-medium text-text-muted">Centrum</span>
      </span>
    </span>
  );
}

/** Logo se slovem „max“ (malými písmeny, tučně), jak je na značce. */
export function LogoMax({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Logo />
      <span className="text-xl font-extrabold leading-none tracking-tight text-text">max</span>
    </span>
  );
}
