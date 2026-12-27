import { ArrowLeft, ArrowRight, Check, Undo2 } from 'lucide-react';
import type { Krok } from '@shared/protokol';
import { Button, cn } from '../../ui';
import { KROK_POPIS, stavKroku } from '../../vysetreni/model';
import { hlavniAkce, predchoziKrok, textAktualnihoKroku } from './model';

export interface KrokyRadaProps {
  kroky: readonly Krok[];
  /** Zobrazený krok potvrzený medvídkem. */
  aktualni: Krok | null;
  /** krok právě odeslaný, ještě nepotvrzený */
  odesilam: Krok | null;
  /** medvídek je připojený a smí dostat krok */
  dostupny: boolean;
  chyba: string;
  onKrok: (krok: Krok) => void;
  onVratit: () => void;
}

/** Řada kroužků: hotové zelené s fajfkou, aktuální větší v akcentu, další prázdné. Jen ukazuje, neovládá. */
function Krouzky({ kroky, aktualni }: { kroky: readonly Krok[]; aktualni: Krok | null }) {
  return (
    <ol aria-label="Kroky vyšetření" className="m-0 grid list-none p-0 min-[540px]:auto-cols-fr min-[540px]:grid-flow-col">
      {kroky.map((krok, i) => {
        const s = stavKroku(kroky, krok, aktualni);
        const jeAktualni = s === 'aktualni';
        const hotovo = s === 'hotovo';
        const caraHotova = i < kroky.length - 1 && stavKroku(kroky, kroky[i + 1], aktualni) !== 'dalsi' && stavKroku(kroky, kroky[i + 1], aktualni) !== 'cekajici';
        return (
          <li key={krok} aria-current={jeAktualni ? 'step' : undefined} className="relative flex min-w-0 items-center gap-2 min-[540px]:flex-col min-[540px]:gap-1.5">
            {i < kroky.length - 1 ? (
              <span aria-hidden className={cn('absolute left-4 top-1/2 h-full w-0.5 min-[540px]:left-1/2 min-[540px]:top-[1.125rem] min-[540px]:h-0.5 min-[540px]:w-full', caraHotova ? 'bg-ok' : 'bg-border')} />
            ) : null}
            <span className="relative flex h-8 w-8 shrink-0 items-center justify-center min-[540px]:h-9 min-[540px]:w-9">
              <span
                aria-hidden
                className={cn(
                  'flex items-center justify-center rounded-full font-semibold transition-transform duration-150',
                  hotovo && 'h-7 w-7 bg-ok text-surface-1',
                  jeAktualni && 'h-7 w-7 bg-accent text-accent-fg ring-2 ring-accent-soft min-[540px]:h-9 min-[540px]:w-9 min-[540px]:ring-4',
                  !hotovo && !jeAktualni && 'h-7 w-7 border-2 border-border-strong bg-surface-1 text-sm text-text-muted',
                )}
              >
                {hotovo ? <Check className="h-4 w-4" strokeWidth={3} /> : i + 1}
              </span>
            </span>
            <span className={cn('min-w-0 max-w-full px-0.5 text-sm [overflow-wrap:anywhere] min-[540px]:text-center min-[540px]:text-xs', jeAktualni ? 'font-semibold text-text' : 'text-text-muted')}>
              {KROK_POPIS[krok]}
            </span>
            <span className="sr-only">{hotovo ? ', hotovo' : jeAktualni ? ', právě probíhá' : ''}</span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * Průvodce vyšetřením na kartě: kroužky a jedno velké tlačítko „Další krok: … →“ (nejdůležitější v aplikaci),
 * vedle malé „←“ o krok zpět. Krok posílá stejné api.faze jako Stepper v panelu (přes useKroky).
 */
export function KrokyRada({ kroky, aktualni, odesilam, dostupny, chyba, onKrok, onVratit }: KrokyRadaProps) {
  const akce = hlavniAkce(kroky, aktualni);
  const zpet = predchoziKrok(kroky, aktualni);
  const posila = odesilam != null;

  return (
    <div className="flex flex-col gap-3">
      <p role="status" aria-live="polite" className="text-sm font-medium text-text-muted">
        {posila ? `Čekám na potvrzení kroku „${KROK_POPIS[odesilam]}“.` : textAktualnihoKroku(kroky, aktualni)}
      </p>
      <Krouzky kroky={kroky} aktualni={aktualni} />
      <div className="flex items-stretch gap-2">
        <Button
          variant="secondary"
          className="!min-h-14 w-14 shrink-0 !px-0"
          disabled={!zpet || !dostupny || posila}
          aria-label={zpet ? `O krok zpět: ${KROK_POPIS[zpet]}` : 'O krok zpět'}
          title={zpet ? `O krok zpět: ${KROK_POPIS[zpet]}` : 'O krok zpět'}
          onClick={() => zpet && onKrok(zpet)}
        >
          <ArrowLeft aria-hidden className="h-5 w-5" />
        </Button>
        {akce.druh === 'krok' ? (
          <Button
            variant={dostupny ? 'primary' : 'secondary'}
            className="!min-h-14 min-w-0 flex-1 !justify-between !px-3 py-2 text-left text-base font-semibold leading-tight sm:!px-5 sm:text-lg"
            disabled={!dostupny}
            loading={posila}
            onClick={() => onKrok(akce.krok)}
          >
            <span className="min-w-0 [overflow-wrap:anywhere]">{posila ? 'Čekám…' : akce.text}</span>
            {posila ? null : akce.posledni ? <Check aria-hidden className="h-5 w-5 shrink-0" /> : <ArrowRight aria-hidden className="h-5 w-5 shrink-0" />}
          </Button>
        ) : (
          <Button variant="primary" className="!min-h-14 min-w-0 flex-1 !justify-between !px-3 py-2 text-left text-base font-semibold leading-tight sm:!px-5 sm:text-lg" disabled={posila} onClick={onVratit}>
            <span className="min-w-0 [overflow-wrap:anywhere]">{akce.text}</span>
            <Undo2 aria-hidden className="h-5 w-5 shrink-0" />
          </Button>
        )}
      </div>
      {!dostupny && akce.druh === 'krok' ? (
        <p className="text-sm font-medium text-warn-ink">Medvídkovi teď nelze posílat kroky vyšetření.</p>
      ) : null}
      {chyba ? <p role="alert" className="text-sm font-medium text-danger-ink">{chyba}</p> : null}
    </div>
  );
}
