import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PawPrint, UserRoundPlus, WifiOff } from 'lucide-react';
import type { Upozorneni } from '@shared/udalosti';
import { useAlerts } from '../../alerts/AlertsProvider';
import { VyreseniDialog } from '../../alerts/PrivolaniOverlay';
import { PanelZarizeni } from '../../components/PanelZarizeni';
import { VydatDialog } from '../../components/VydatDialog';
import { usePohledy } from '../../hooks/usePohledy';
import type { PohledZarizeni } from '../../lib/zarizeni';
import { useUcet } from '../../ucty/ucet';
import { Button, EmptyState, Skeleton, useShortcuts } from '../../ui';
import { VratitDialog } from '../Zarizeni/VratitDialog';
import { MedvidekKarta } from './MedvidekKarta';
import { rozdelit, souhrnHlavicky, upozorneniKarty } from './model';
import { RictOkno, SouhrnOkno } from './Okna';
import { OstatniRadek, VolnyMedvidek } from './Ostatni';

/**
 * Medvídci: hlavní obrazovka sestry. Velká karta pro každého medvídka u dítěte (kroky vyšetření, prosby, strach,
 * rozhovor, akce), dole volní medvídci s „Vydat“ a jeden řádek pro offline. Vydat, provést kroky a vrátit
 * jde bez odchodu z obrazovky. Respektuje výběr oddělení (usePohledy). Stará nástěnka je na /prehled.
 */
export default function MedvidciScreen() {
  const { nacteno, pohledy, now } = usePohledy();
  const { vsechna } = useAlerts();
  const { zamceno } = useUcet();
  const [params, setParams] = useSearchParams();
  const [vydatPro, setVydatPro] = useState<PohledZarizeni | null>(null);
  const [vydatOtevreno, setVydatOtevreno] = useState(false);
  const [vratitPro, setVratitPro] = useState<PohledZarizeni | null>(null);
  const [rictPro, setRictPro] = useState<string | null>(null);
  const [souhrnPro, setSouhrnPro] = useState<string | null>(null);
  const [vyresit, setVyresit] = useState<Upozorneni | null>(null);

  const skupiny = useMemo(() => rozdelit(pohledy), [pohledy]);

  const vydat = (p: PohledZarizeni | null) => {
    setVydatPro(p);
    setVydatOtevreno(true);
  };
  useShortcuts({
    n: (e) => {
      e.preventDefault();
      vydat(null);
    },
  });

  // boční panel medvídka (celý přepis s PINem, podrobnosti) drží adresa jako na /prehled: ?zarizeni=<id>&tab=<záložka>
  const otevreneId = params.get('zarizeni');
  const otevreny = pohledy.find((p) => p.device.id === otevreneId) ?? null;
  const otevritPanel = (p: PohledZarizeni, tab?: string) => {
    const next = new URLSearchParams(params);
    next.set('zarizeni', p.device.id);
    if (tab) next.set('tab', tab);
    else next.delete('tab');
    setParams(next);
  };
  const zavritPanel = () => {
    const next = new URLSearchParams(params);
    next.delete('zarizeni');
    next.delete('tab');
    setParams(next, { replace: true });
  };

  if (!nacteno) {
    return (
      <div className="flex flex-col gap-5" role="status" aria-label="Načítám medvídky">
        <h1 className="text-2xl font-semibold">Medvídci</h1>
        <Skeleton className="h-72 w-full" />
        <Skeleton className="h-16 w-full" />
      </div>
    );
  }

  const zadny = pohledy.length === 0;
  const lzeVydat = skupiny.volni.length > 0;

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
        <div>
          <h1 className="text-2xl font-semibold">Medvídci</h1>
          {!zadny ? <p className="num text-text-muted">{souhrnHlavicky(skupiny)}</p> : null}
        </div>
        {lzeVydat && skupiny.uDiteti.length > 0 ? (
          <Button className="min-h-11" icon={<UserRoundPlus className="h-4 w-4" />} onClick={() => vydat(null)} title="Zkratka: N">
            Vydat medvídka
          </Button>
        ) : null}
      </header>

      {zadny ? (
        <EmptyState
          icon={<WifiOff className="h-5 w-5" />}
          title="Žádný medvídek není připojený"
          text="Zapněte medvídka ve stejné Wi-Fi síti jako tento počítač. Do deseti sekund se tu objeví."
        />
      ) : (
        <>
          <section aria-labelledby="m-u-deti" className="flex flex-col gap-3">
            <h2 id="m-u-deti" className="sr-only">Medvídci u dětí</h2>
            {skupiny.uDiteti.length > 0 ? (
              <div className="grid items-start gap-4 xl:grid-cols-2">
                {skupiny.uDiteti.map((p) => (
                  <MedvidekKarta
                    key={p.device.id}
                    pohled={p}
                    upozorneni={upozorneniKarty(vsechna, p.device.id, zamceno)}
                    onVyresit={setVyresit}
                    onPrepis={() => otevritPanel(p, 'rozhovory')}
                    onRict={() => setRictPro(p.device.id)}
                    onSouhrn={() => setSouhrnPro(p.device.id)}
                    onVratit={() => setVratitPro(p)}
                  />
                ))}
              </div>
            ) : (
              <EmptyState
                icon={<PawPrint className="h-5 w-5" />}
                title="Žádný medvídek u dítěte"
                text={lzeVydat ? 'Vydejte ho tlačítkem Vydat.' : 'Vydejte ho tlačítkem Vydat, až bude některý medvídek online.'}
                action={lzeVydat ? (
                  <Button variant="primary" size="lg" className="min-h-12" icon={<UserRoundPlus className="h-5 w-5" />} onClick={() => vydat(null)}>
                    Vydat
                  </Button>
                ) : undefined}
              />
            )}
          </section>

          {skupiny.volni.length > 0 ? (
            <section aria-labelledby="m-volni" className="flex flex-col gap-2">
              <h2 id="m-volni" className="text-base">
                Volní <span className="num font-normal text-text-muted">({skupiny.volni.length})</span>
              </h2>
              <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {skupiny.volni.map((p) => <VolnyMedvidek key={p.device.id} pohled={p} onVydat={() => vydat(p)} />)}
              </ul>
            </section>
          ) : null}

          <OstatniRadek ostatni={skupiny.ostatni} now={now} onOtevrit={(p) => otevritPanel(p)} />
        </>
      )}

      <PanelZarizeni pohled={otevreny} now={now} onClose={zavritPanel} volni={skupiny.volni} />
      <VydatDialog open={vydatOtevreno} onClose={() => setVydatOtevreno(false)} zarizeni={vydatPro?.device ?? null} volni={skupiny.volni} onHotovo={() => undefined} />
      <VratitDialog pohled={vratitPro} onClose={() => setVratitPro(null)} />
      <RictOkno id={rictPro} onClose={() => setRictPro(null)} />
      <SouhrnOkno id={souhrnPro} onClose={() => setSouhrnPro(null)} />
      <VyreseniDialog u={vyresit} onClose={() => setVyresit(null)} />
    </div>
  );
}
