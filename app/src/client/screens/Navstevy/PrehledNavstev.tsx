import { ArrowRight, UserRoundPlus } from 'lucide-react';
import { KROK_POPIS } from '@shared/protokol';
import type { Navsteva } from '@shared/vysetreni';
import { diteSVekem } from '../../components/vydat/model';
import { useCekarna } from '../../hooks/useCekajiciNavstevy';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { Button, cn } from '../../ui';
import { PripravaDitete } from '../../vysetreni/PripravaDitete';
import { termin, vysetreniText } from './model';
import { platnyKodDo, PozvatRodice } from './PozvankaDialog';

interface Vlastnosti {
  seznam: readonly Navsteva[];
  volni: readonly PohledZarizeni[];
  ted: number;
  vydat: (navsteva: Navsteva) => void;
  /** Na nástěnce zůstane jen hlavní akce. Kompletní správa je v Návštěvách. */
  sprava?: {
    otevrit: (n: Navsteva) => void;
    uzavrit: (n: Navsteva) => void;
  };
}

export function PrehledNavstev({ seznam, volni, ted, vydat, sprava }: Vlastnosti) {
  const { chyba } = useCekarna();
  const { spojeni } = useLive();
  const { oddeleni } = useOddeleni();
  const dostupne = new Set(volni.map((p) => p.device.oddeleni));
  const spojeno = spojeni === 'pripojeno';
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-surface-1">
      {seznam.map((n) => {
        const ceka = n.stav === 'ceka';
        const cas = termin(n, ted);
        const volny = dostupne.has(n.oddeleni);
        const pozvan = platnyKodDo(n.rodic, ted);
        const Nadpis = sprava ? 'h2' : 'h3';
        return (
          <li key={n.id} className={cn(
            'grid min-w-0 grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-3 gap-y-2 px-3 py-4 sm:gap-x-5 sm:px-5',
            sprava ? 'lg:grid-cols-[6rem_minmax(12rem,1fr)_minmax(12rem,1fr)] xl:grid-cols-[6rem_minmax(13rem,1fr)_minmax(14rem,1fr)_auto]'
              : 'lg:grid-cols-[6rem_minmax(12rem,1fr)_minmax(15rem,1fr)_auto]',
          )}>
            <div className="min-w-0">
              {cas ? (
                <time dateTime={cas.iso} className="num block">
                  <span className="block text-lg font-semibold leading-tight">{cas.cas}</span>
                  {cas.pasmo && <span className="block text-sm">{cas.pasmo}</span>}
                  <span className="mt-1 block text-sm text-text-muted">{cas.den}</span>
                </time>
              ) : <span className="text-sm text-text-muted">Čas neurčen</span>}
            </div>
            <div className="min-w-0 [overflow-wrap:anywhere]">
              <Nadpis className="text-lg font-semibold leading-tight">{diteSVekem(n.dite_jmeno || 'Dítě bez jména', n.dite_vek)}</Nadpis>
              <p className="mt-1">{vysetreniText(n)}{n.nazev_zarizeni ? ' · ' + n.nazev_zarizeni : ''}</p>
              {(!oddeleni || n.umisteni) && <p className="mt-0.5 text-sm text-text-muted">{[!oddeleni && n.oddeleni, n.umisteni].filter(Boolean).join(' · ')}</p>}
              {n.faze_aktualni && !ceka && <p className="mt-1 text-sm font-medium">{KROK_POPIS[n.faze_aktualni]}</p>}
            </div>
            <div className="col-span-full min-w-0 sm:col-start-2 lg:col-span-1">
              <PripravaDitete navsteva={n} kompaktni />
              {(n.rodic?.pripojen || pozvan) && (
                <p className="mt-1 text-sm text-text-muted">{n.rodic?.pripojen ? 'Rodič má přístup' : 'Rodič má pozvánku'}</p>
              )}
            </div>
            <div className={cn('col-span-full flex min-w-0 flex-wrap items-center gap-2 sm:col-start-2',
              sprava ? 'xl:col-span-1 xl:max-w-[30rem] xl:justify-end' : 'lg:col-span-1 lg:self-center')}>
              {ceka ? (volny ? (
                <Button
                  icon={<UserRoundPlus className="h-4 w-4" aria-hidden />}
                  aria-label={`Vydat medvídka pro dítě ${n.dite_jmeno}`}
                  className="text-accent-ink"
                  disabled={!spojeno || Boolean(chyba)}
                  onClick={() => vydat(n)}
                >Vydat medvídka</Button>
              ) : <p className="max-w-44 text-sm text-text-muted">Na oddělení není volný medvídek.</p>) : (
                sprava && <Button onClick={() => sprava.otevrit(n)}>K medvídkovi <ArrowRight className="h-4 w-4" aria-hidden /></Button>
              )}
              {sprava && (
                <>
                  <PozvatRodice key={n.id} navsteva={n} />
                  {ceka && <Button variant="ghost" disabled={!spojeno || Boolean(chyba)} onClick={() => sprava.uzavrit(n)}>Uzavřít</Button>}
                </>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
