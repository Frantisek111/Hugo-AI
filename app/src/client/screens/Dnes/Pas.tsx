/** Pás oddělení: dnešek jedním pohledem. Jeden povrch, ne řada stejných dlaždic. */
import { Link } from 'react-router-dom';
import { UROVNE, UROVEN_POPIS, type PasOddeleni } from '@shared/udalosti';
import { Card, cn, TONE_SOFT } from '../../ui';
import { odezva, popisDeti, trvani } from './model';
import { UROVEN_VZHLED } from './Momenty';

function Udaj({ hodnota, popis, sirsi, nahrada }: { hodnota: string; popis: string; sirsi?: boolean; nahrada?: string }) {
  return (
    // v DOM je popis před hodnotou (správně pro čtečky), vizuálně je hodnota nahoře
    <div className={cn('flex flex-col-reverse justify-end', sirsi && 'col-span-2 sm:col-span-1')}>
      <dt className="text-sm text-text-muted">{popis}</dt>
      <dd className="font-display text-3xl font-semibold tabular-nums leading-tight">
        {nahrada ? (
          <>
            <span aria-hidden>{hodnota}</span>
            <span className="sr-only">{nahrada}</span>
          </>
        ) : (
          hodnota
        )}
      </dd>
    </div>
  );
}

export function Pas({ pas }: { pas: PasOddeleni }) {
  return (
    <Card as="section" aria-label="Oddělení dnes" padding="none" className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_auto]">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-4 px-5 py-4 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <Udaj sirsi hodnota={String(pas.deti)} popis={popisDeti(pas.deti)} />
        <Udaj hodnota={trvani(pas.celkovy_cas_s)} popis="celkový čas rozhovorů" />
        <Udaj
          hodnota={odezva(pas.prumerna_odezva_ms)}
          popis="průměrná doba odpovědi"
          nahrada={pas.prumerna_odezva_ms === null ? 'zatím bez dat' : undefined}
        />
      </dl>
      <div className="flex flex-col justify-center gap-2 rounded-b-lg border-t border-border bg-surface-2 px-5 py-4 lg:rounded-r-lg lg:rounded-bl-none lg:border-l lg:border-t-0">
        <div className="flex flex-wrap items-center justify-between gap-x-6">
          <h2 className="font-sans text-sm font-semibold tracking-normal">Upozornění dnes</h2>
          <Link
            to="/upozorneni"
            className="-my-2 inline-flex min-h-11 items-center rounded text-sm font-semibold text-accent-ink underline underline-offset-4"
          >
            Všechna upozornění
          </Link>
        </div>
        <ul className="flex flex-wrap gap-2">
          {[...UROVNE].reverse().map((u) => {
            const pocet = pas.upozorneni[u];
            const { Ikona, barvaIkony, ton } = UROVEN_VZHLED[u];
            return (
              <li
                key={u}
                className={cn(
                  'inline-flex min-h-9 items-center gap-2 rounded-sm border px-3 text-sm font-semibold',
                  // nula nekřičí barvou; ikona a slovo úroveň drží dál
                  pocet > 0 ? TONE_SOFT[ton] : 'border-border bg-surface-1 text-text-muted',
                )}
              >
                <Ikona className={cn('h-4 w-4', pocet === 0 && barvaIkony)} aria-hidden />
                {UROVEN_POPIS[u]}
                <span className="font-display text-lg tabular-nums">{pocet}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}
