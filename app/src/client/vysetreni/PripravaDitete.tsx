import { Star } from 'lucide-react';
import { KROK_POPIS, krokyPro } from '@shared/protokol';
import type { Navsteva } from '@shared/vysetreni';
import { cn } from '../ui';

export function PripravaDitete({ navsteva, kompaktni = false }: { navsteva: Navsteva | undefined; kompaktni?: boolean }) {
  if (!navsteva) return null;
  const kroky = krokyPro(navsteva.vysetreni);
  const priprava = new Map(navsteva.priprava?.map((p) => [p.krok, p.jak]));
  const pocet = kroky.filter((krok) => priprava.has(krok)).length;
  const plan = navsteva.plan;

  return (
    <div className="min-w-0 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="text-sm font-medium">Připraveno <span className="num">{pocet}/{kroky.length}</span></p>
        <ul aria-label="Příprava na jednotlivé kroky" className="flex items-center gap-1.5">
          {kroky.map((krok) => {
            const stav = priprava.get(krok);
            const popis = `${KROK_POPIS[krok]} – ${stav === 'zkouska' ? 'zkouška nanečisto' : stav === 'vysvetleno' ? 'vysvětleno' : 'zatím nepřipraveno'}`;
            return <li key={krok} title={popis} className="flex h-4 w-4 items-center justify-center">
              <span className="sr-only">{popis}</span>
              {stav === 'zkouska' ? <Star aria-hidden className="h-3.5 w-3.5 fill-accent text-accent" /> : (
                <span aria-hidden className={cn('h-2.5 w-2.5 rounded-full border', stav ? 'border-accent bg-accent' : 'border-border-strong')} />
              )}
            </li>;
          })}
        </ul>
      </div>
      {plan && (
        <div className={cn('break-words', !kompaktni && 'rounded border border-border bg-surface-2 px-3 py-2.5')}>
          <p className={cn('whitespace-pre-wrap font-semibold [overflow-wrap:anywhere]', kompaktni ? 'text-base' : 'text-lg')}><span>Statečný plán</span>{' – '}{plan.text}</p>
          <p className="text-sm text-text-muted">{plan.zdroj === 'max' ? 'Od Huga' : 'Z domova (aplikace)'}</p>
        </div>
      )}
    </div>
  );
}

export function TichaInformace() {
  return <span className="inline-flex shrink-0 items-center" title="Nepřečtená tichá informace">
    <span aria-hidden className="h-2 w-2 rounded-full bg-text-muted" />
    <span className="sr-only">Nepřečtená tichá informace</span>
  </span>;
}
