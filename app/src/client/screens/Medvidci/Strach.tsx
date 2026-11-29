import { cn } from '../../ui';
import { jeStrach, strachTon, type StrachHodnota } from '../../vysetreni/model';
import { textStrachu } from './model';

const TECKA = { ok: 'bg-ok', warn: 'bg-warn', danger: 'bg-danger' } as const;

/** Pět teček stupnice 0 až 5: plné do hodnoty. Grafika jen doplňuje číslo vedle. */
function Stupnice({ hodnota }: { hodnota: number }) {
  const ton = strachTon(hodnota);
  return (
    <span aria-hidden className="inline-flex items-center gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={cn('h-2 w-2 rounded-full', i <= hodnota ? TECKA[ton as keyof typeof TECKA] : 'bg-surface-3')} />
      ))}
    </span>
  );
}

function Hodnota({ popisek, hodnota }: { popisek: string; hodnota: StrachHodnota }) {
  const zname = jeStrach(hodnota);
  return (
    <div className="flex items-center gap-2">
      <dt className="text-text-muted">{popisek}:</dt>
      <dd className={cn('num flex items-center gap-2', zname ? 'font-semibold' : 'text-text-muted')}>
        {textStrachu(hodnota)}
        {zname ? <Stupnice hodnota={hodnota} /> : null}
      </dd>
    </div>
  );
}

/** Strach dítěte malými čísly: „Před: 4 z 5“, „Po: 1 z 5“; neměřený „neměřeno“, nikdy otazník. */
export function Strach({ pred, po }: { pred: StrachHodnota; po: StrachHodnota }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <h4 className="text-xs font-semibold text-text-muted">Strach (0 až 5)</h4>
      <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-sm">
        <Hodnota popisek="Před" hodnota={pred} />
        <Hodnota popisek="Po" hodnota={po} />
      </dl>
    </div>
  );
}
