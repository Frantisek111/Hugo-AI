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

/**
 * Název aplikace: logo „hugo“ (pixelové srdce + slovo, soubor z hugo/logo, světlá a tmavá varianta) a „Centrum“.
 * bezTextu = třída, která na úzké liště skryje slovo; místo něj zůstane jen srdce.
 */
export function Znacka({ className, bezTextu, mobilni }: { className?: string; bezTextu?: string; mobilni?: boolean }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      {/* úzká lišta (< 900 px) skrývá slovo třídou bezTextu, zůstane srdce */}
      {bezTextu ? <Logo className="hidden max-[899px]:inline-block" /> : null}
      <span className={cn('inline-flex items-center gap-1.5 leading-none', bezTextu)}>
        <img src="/hugo-logo.svg" alt="HUGO" className="h-6 w-auto dark:hidden" />
        <img src="/hugo-logo-dark.svg" alt="HUGO" className="hidden h-6 w-auto dark:block" />
        <span className={cn('text-base font-medium text-text-muted', mobilni && 'max-[399px]:hidden')}>Centrum</span>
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
