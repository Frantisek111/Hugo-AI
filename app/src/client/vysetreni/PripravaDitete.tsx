import { ChevronDown } from 'lucide-react';
import { KROK_POPIS, krokyPro } from '@shared/protokol';
import type { Navsteva } from '@shared/vysetreni';
import { cn } from '../ui';

export function PripravaDitete({ navsteva, kompaktni = false }: { navsteva: Navsteva | undefined; kompaktni?: boolean }) {
  if (!navsteva) return null;
  const kroky = krokyPro(navsteva.vysetreni);
  const priprava = new Map(navsteva.priprava?.map((p) => [p.krok, p.jak]));
  const pocet = kroky.filter((krok) => priprava.has(krok)).length;
  const plan = navsteva.plan;
  if (!kroky.length && !plan) return null;

  return (
    <div className="min-w-0 space-y-2">
      {kroky.length > 0 ? (
        <details className="group min-w-0 text-sm" onClick={(e) => e.stopPropagation()}>
          <summary className="flex min-h-9 w-fit max-w-full cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded py-1 hover:text-accent coarse:min-h-11 [&::-webkit-details-marker]:hidden">
            <span aria-hidden className="flex w-20 shrink-0 gap-1">
              {kroky.map((krok) => <span key={krok} className={cn('h-1.5 flex-1 rounded-sm', priprava.has(krok) ? 'bg-accent' : 'bg-border')} />)}
            </span>
            <span className="num font-medium">Připraveno {pocet}/{kroky.length}</span>
            <ChevronDown className="h-4 w-4 text-text-muted group-open:rotate-180" aria-hidden />
          </summary>
          <ul aria-label="Příprava na jednotlivé kroky" className="mb-1 space-y-1 border-l-2 border-border pl-3">
            {kroky.map((krok) => {
              const stav = priprava.get(krok);
              return <li key={krok} className="break-words">
                <span className="font-medium">{KROK_POPIS[krok]}</span>
                <span className="text-text-muted"> – {stav === 'zkouska' ? 'vyzkoušeno nanečisto' : stav === 'vysvetleno' ? 'vysvětleno' : 'bez záznamu'}</span>
              </li>;
            })}
          </ul>
        </details>
      ) : null}
      {plan && (
        <div className={cn('break-words', !kompaktni && 'rounded border border-border bg-surface-2 px-3 py-2.5')}>
          <p className="text-sm text-text-muted">Statečný plán {plan.zdroj === 'max' ? 'od Huga' : 'z domova'}</p>
          <p className={cn('whitespace-pre-wrap font-medium [overflow-wrap:anywhere]', !kompaktni && 'text-lg')}>{plan.text}</p>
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
