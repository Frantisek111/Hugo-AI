import { cn } from '../ui';

/** Pixelové srdce Huga z dodaného loga, v ostrých hranách původní předlohy. */
const SRDCE = [
  '.PP.PP.',
  'PPPPPPP',
  'PPPTPPP',
  '.PPPPP.',
  '..PPP..',
  '...P...',
];

/** Znak HUGO Centrum: fialové pixelové srdce s růžovým středem. */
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

/** Název aplikace se znakem: pixelové srdce, „HUGO“ tučně a „Centrum“. */
export function Znacka({ className, bezTextu }: { className?: string; bezTextu?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Logo />
      <span className={cn('inline-flex items-baseline gap-1.5 leading-none', bezTextu)}>
        <span className="text-lg font-extrabold tracking-tight text-text">HUGO</span>
        <span className="text-base font-medium text-text-muted">Centrum</span>
      </span>
    </span>
  );
}

/** Samostatné logo Hugo z dodaného obrázku. */
export function LogoMax({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Logo />
      <span className="text-xl font-extrabold leading-none tracking-tight text-text">hugo</span>
    </span>
  );
}
