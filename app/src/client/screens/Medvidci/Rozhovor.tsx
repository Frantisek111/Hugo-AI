import { ChevronRight, Lock } from 'lucide-react';
import { usePosledniRadky } from '../../vysetreni/useVysetreni';
import { posledniDveRadky } from './model';

const KDO = { dite: 'Dítě', hugo: 'Hugo' } as const;

/**
 * Poslední dvě věty rozhovoru šedě. Klik otevře celý přepis v panelu medvídka (záložka Rozhovory, chráněná PINem).
 * Věty se načítají stejně jako v panelu vyšetření (usePosledniRadky, po nové replice, nejvýš jednou za 8 s).
 */
export function Rozhovor({ id, onOtevrit }: { id: string; onOtevrit: () => void }) {
  const radky = posledniDveRadky(usePosledniRadky(id));
  return (
    <button
      type="button"
      onClick={onOtevrit}
      className="group flex min-h-11 w-full items-start gap-3 rounded border border-border bg-surface-2 px-3 py-2 text-left text-sm text-text-muted hover:border-border-strong"
    >
      <span className="min-w-0 flex-1">
        <span className="sr-only">Celý přepis rozhovoru (chráněno PINem). </span>
        {radky.length === 0 ? (
          <span className="block">Zatím žádný rozhovor.</span>
        ) : (
          radky.map((r) => (
            <span key={`${r.kdo}-${r.cas}`} className="block truncate">
              <span className="font-medium">{KDO[r.kdo]}:</span> {r.text}
            </span>
          ))
        )}
      </span>
      <span aria-hidden className="flex shrink-0 items-center gap-1 self-center text-xs">
        <Lock className="h-3.5 w-3.5" />
        Přepis
        <ChevronRight className="h-4 w-4" />
      </span>
    </button>
  );
}
