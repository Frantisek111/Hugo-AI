import { useEffect, useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { ArrowLeftRight, Maximize, Volume2, VolumeX, X } from 'lucide-react';
import { KROK_POPIS, JAZYK_POPIS } from '@shared/protokol';
import type { UlozenaUdalost } from '@shared/udalosti';
import { useAlerts } from '../../alerts/AlertsProvider';
import { BEZ_SPOJENI, useLive, vypadek } from '../../hooks/useLive';
import { usePrepisNavstevy } from '../../hooks/usePrepisNavstevy';
import { detiText } from '../../lib/zarizeni';
import { Button, StatusDot, cn } from '../../ui';
import { useUcet } from '../../ucty/ucet';
import { DychaciKruh } from '../../vysetreni/DychaciKruh';
import { dalsiKrok } from '../../vysetreni/model';
import { Stepper } from '../../vysetreni/Stepper';
import { StrachPredPo } from '../../vysetreni/StrachPredPo';
import { useKroky } from '../../vysetreni/useKroky';
import type { PohledVysetreni } from '../../vysetreni/useVysetreni';
import { kartaUpozorneni, stavMedvidka, vetyPrepisu } from './model';
import { Prepis } from './Prepis';
import { KartaDole } from './Volani';

// Pět kroků se vejde do sloupce 52 rem i s mezerami. V užším prostoru je Stepper zalomí v pořadí vyšetření.
const STEPPER_NA_PLATNE = cn(
  '[&_ol]:gap-[0.5rem] [&_li]:basis-[9.5rem]',
  '[&_button]:h-full [&_button]:min-h-[7rem] [&_button]:items-center [&_button]:justify-center [&_button]:gap-[0.2rem]',
  '[&_button]:px-[0.2rem] [&_button]:py-[0.4rem] [&_button]:text-center [&_button]:text-[1.45rem] [&_button]:leading-tight',
  '[&_button>span]:max-w-full [&_button>span]:[overflow-wrap:anywhere] [&_button>span:first-child]:flex-col [&_button>span:first-child]:gap-[0.3rem]',
  '[&_button>span:first-child>span:first-child]:h-[2.4rem] [&_button>span:first-child>span:first-child]:w-[2.4rem] [&_button>span:first-child>span:first-child]:text-[1.4rem]',
  '[&_button>span:last-child]:text-[1.4rem] [&_button>span:last-child]:leading-tight',
);

// Šipka má pevnou šířku, políčka před a po si rozdělí zbytek. Na plátně zůstanou široká 11 rem.
const STRACH_NA_PLATNE = cn(
  'w-full [&_section]:gap-[0.6rem] [&_section>div]:w-full [&_section>div]:max-w-[28rem] [&_section>div]:gap-[1rem]',
  '[&_section>div>div]:min-w-0 [&_section>div>div]:flex-1 [&_section>div>div]:px-[0.5rem] [&_section>div>div]:py-[0.6rem]',
  '[&_section>div>div>span:first-child]:text-[length:min(7rem,20vw)] [&_section>div>div>span:last-child]:text-[1.5rem] [&_section>div>div>span:last-child]:leading-tight',
  '[&_section>div>svg]:h-[4rem] [&_section>div>svg]:w-[4rem] [&_section>p]:text-center [&_section>p]:text-[1.5rem] [&_section>p]:leading-snug',
);
const KRUH_NA_PLATNE = 'gap-[0.4rem] [&>div]:h-[12rem] [&>div]:w-[12rem] [&>div>span]:text-[1.5rem] [&>figcaption]:text-[1.4rem] [&>figcaption]:leading-tight';

/** Po kliknutí myší se tlačítko dolní lišty pustí, aby mezerník dál posouval vyšetření. */
const pustit = (fn: () => void) => (e: MouseEvent<HTMLButtonElement>) => {
  if (e.detail > 0) e.currentTarget.blur();
  fn();
};

function useTed(ms: number): number {
  const [ted, setTed] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setTed(Date.now()), ms);
    return () => window.clearInterval(t);
  }, [ms]);
  return ted;
}

function Hlaseni({ children, chyba }: { children: ReactNode; chyba?: boolean }) {
  return <p role={chyba ? 'alert' : undefined} className={cn('text-[1.4rem] leading-snug', chyba ? 'font-semibold text-danger-ink' : 'text-text-muted')}>{children}</p>;
}

export interface PlochaProps {
  pohled: PohledVysetreni;
  celaObrazovka: boolean;
  onCelaObrazovka: () => void;
  onZmenit: () => void;
  onUkoncit: () => void;
}

const repliky = (udalosti: UlozenaUdalost[]) => udalosti.filter((u) => u.typ === 'replika');

/** Výběr i plátno rozliší chybějící párování od odpojeného medvídka. */
export function stavPrezentace({ device, spojeni }: Pick<PohledVysetreni, 'device' | 'spojeni'>): ReturnType<typeof stavMedvidka> {
  if (!spojeni && !device.mac) return { text: 'Nespárovaný', tone: 'offline' };
  return stavMedvidka(spojeni);
}

/** Plátno jednoho medvídka: vlevo přepis, vpravo kroky, strach a upozornění, dole stav a ukončení. */
export function Plocha({ pohled, celaObrazovka, onCelaObrazovka, onZmenit, onUkoncit }: PlochaProps) {
  const { snapshot, spojeni: server } = useLive();
  const { vsechna, privolani, prosby, zvuk } = useAlerts();
  const vola = privolani.length > 0;
  const { zamceno } = useUcet();
  const { device, spojeni, navsteva, kroky, faze, dychani, osa, jazyk, pred, po, dostupny } = pohled;
  const id = device.id;
  const prikazy = useKroky(id, faze, navsteva?.id ?? null);
  const prepis = usePrepisNavstevy(id, repliky, { opakovatPoChybe: true });
  const ted = useTed(30_000);

  const zacatek = navsteva?.zacatek;
  const jmenoVNavsteve = navsteva?.dite_jmeno ?? '';
  const vety = useMemo(
    () => vetyPrepisu(prepis.data ?? [], zacatek ? { zacatek, dite_jmeno: jmenoVNavsteve } : null, ted),
    [prepis.data, zacatek, jmenoVNavsteve, ted],
  );
  const karta = kartaUpozorneni(vsechna, id, zacatek ?? null, prosby);

  const jmeno = jmenoVNavsteve || device.CHILD_NAME;
  const stav = stavPrezentace(pohled);
  const hlasitost = server === 'pripojeno' && spojeni?.pripojeno ? spojeni.hlasitost : null;
  const dalsi = dalsiKrok(kroky, faze);
  const nazev = /^medv[ií]dek(\s|$)/i.test(device.nazev.trim()) ? device.nazev : `Medvídek ${device.nazev}`;

  return (
    <div className="flex h-dvh flex-col bg-bg text-[1.4rem] leading-normal text-text max-[899px]:h-auto max-[899px]:min-h-dvh">
      <header className="flex flex-wrap items-baseline gap-x-[1.5rem] gap-y-[0.2rem] border-b border-border bg-surface-1 px-[1.5rem] py-[0.8rem]">
        <h1 className="text-[2.2rem] leading-tight">{nazev}</h1>
        {device.umisteni ? <p className="text-[1.5rem] text-text-muted">{device.umisteni}</p> : null}
        <p className="ml-auto flex flex-wrap items-baseline gap-x-[1.5rem] text-[1.7rem]">
          <span className="font-semibold">{device.CHILD_NAME || device.CHILD_AGE ? detiText(device) : 'Nevydaný dítěti'}</span>
          <span>{pohled.vysetreniText}</span>
          {jazyk !== 'cs' ? <span className="text-info-ink">Jazyk: {JAZYK_POPIS[jazyk]}</span> : null}
        </p>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(0,52rem)] grid-rows-[minmax(0,1fr)] gap-[1.2rem] p-[0.9rem_1.2rem] max-[899px]:grid-rows-none max-[899px]:grid-cols-1">
        <section aria-label="Rozhovor" className="flex min-h-0 flex-col max-[899px]:h-[70dvh]">
          {vety.length > 0 ? (
            <Prepis key={navsteva?.id ?? id} vety={vety} jmenoDitete={jmeno} />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-[0.6rem] rounded-lg border border-dashed border-border-strong p-[2rem] text-center">
              <p className="text-[1.9rem] font-semibold">{prepis.chyba ? 'Přepis není dostupný' : prepis.data ? 'Rozhovor ještě nezačal' : 'Načítám rozhovor'}</p>
              {!prepis.chyba ? <p className="text-text-muted">Jakmile dítě a Hugo promluví, jejich věty se tu objeví.</p> : null}
            </div>
          )}
          {prepis.chyba ? <Hlaseni chyba>{prepis.chyba}</Hlaseni> : null}
        </section>

        <div className="flex min-h-0 min-w-0 flex-col gap-[0.8rem] overflow-y-auto max-[899px]:overflow-visible">
          {kroky.length > 0 ? (
            <section aria-label="Vyšetření" className="flex shrink-0 flex-col gap-[0.3rem]">
              <div className={STEPPER_NA_PLATNE}>
                <Stepper
                  kroky={kroky}
                  aktualni={faze}
                  osa={osa}
                  odesilam={prikazy.odesilam}
                  onKrok={(k) => void prikazy.poslat(k)}
                  zakazano={vola || !dostupny || server !== 'pripojeno'}
                  velikost="xl"
                  mezernik={!zamceno && !vola}
                />
              </div>
              {prikazy.chyba ? (
                <Hlaseni chyba>{prikazy.chyba}</Hlaseni>
              ) : prikazy.odesilam ? (
                <Hlaseni>{`Čekám na potvrzení kroku „${KROK_POPIS[prikazy.odesilam]}“.`}</Hlaseni>
              ) : !dostupny ? (
                <Hlaseni>Medvídek zatím není připravený. Počkejte na potvrzení spojení a vydání.</Hlaseni>
              ) : (
                <Hlaseni>{dalsi ? `Mezerník nebo klepnutí: ${KROK_POPIS[dalsi]}` : 'Vyšetření je hotové.'}</Hlaseni>
              )}
            </section>
          ) : null}

          <section aria-label="Strach dítěte" className="flex shrink-0 flex-wrap items-center justify-center gap-x-[2rem] gap-y-[0.8rem] rounded-lg border border-border bg-surface-1 px-[1rem] py-[0.5rem]">
            {dychani ? <DychaciKruh aktivni velikost="xl" className={KRUH_NA_PLATNE} /> : null}
            <div className="flex min-w-0 flex-[1_1_28rem] flex-col items-center gap-[0.2rem]">
              <h2 className="text-[1.5rem]">Strach (0–5)</h2>
              <div className={STRACH_NA_PLATNE}>
                <StrachPredPo pred={pred} po={po} velikost="obri" konec={navsteva?.konec != null} />
              </div>
            </div>
          </section>

          {!vola && <KartaDole karta={karta} zarizeni={snapshot?.zarizeni ?? []} />}
        </div>
      </main>

      <footer className="flex flex-wrap items-center gap-x-[1.6rem] gap-y-[0.3rem] border-t border-border bg-surface-1 px-[1.5rem] py-[0.4rem]">
        <span role="status" className="min-w-0 max-w-full text-[1.8rem] [overflow-wrap:anywhere]">
          <StatusDot tone={stav.tone} text={stav.text} size={16} />
        </span>
        <span className="num inline-flex items-center gap-[0.5rem]">
          {hlasitost === 0 ? <VolumeX className="h-[1.5rem] w-[1.5rem]" aria-hidden /> : <Volume2 className="h-[1.5rem] w-[1.5rem]" aria-hidden />}
          {hlasitost == null ? 'Hlasitost neznámá' : `Hlasitost ${hlasitost} %`}
        </span>
        {vypadek({ snapshot, spojeni: server }) ? <span role="alert" className="font-semibold text-danger-ink">{BEZ_SPOJENI}</span> : null}
        {zvuk !== 'pripraven' ? (
          <span role="status" className="font-semibold text-warn-ink">
            {zvuk === 'nepodporovano' ? 'Zvuk přivolání není dostupný' : 'Zvuk je pozastavený. Zkuste klepnout na obrazovku.'}
          </span>
        ) : null}
        <div className="ml-auto flex min-w-0 max-w-full flex-wrap items-center gap-[0.8rem] [&_button]:max-w-full">
          {!celaObrazovka ? (
            <Button disabled={vola} variant="ghost" icon={<Maximize className="h-[1.4rem] w-[1.4rem]" />} className="min-h-[3rem] px-[1rem]" onClick={pustit(onCelaObrazovka)}>
              Celá obrazovka
            </Button>
          ) : null}
          <Button disabled={vola} variant="ghost" icon={<ArrowLeftRight className="h-[1.4rem] w-[1.4rem]" />} className="min-h-[3rem] px-[1rem]" onClick={onZmenit}>
            Jiný medvídek
          </Button>
          <Button disabled={vola} icon={<X className="h-[1.4rem] w-[1.4rem]" />} className="min-h-[3rem] px-[1.2rem]" onClick={onUkoncit}>
            Ukončit prezentaci
          </Button>
        </div>
      </footer>
    </div>
  );
}
