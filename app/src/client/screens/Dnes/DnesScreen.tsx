/** Obrazovka „Dnes": pás oddělení a předávací list pro každé dítě, které dnes mluvilo s Hugem. */
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, MessagesSquare, RefreshCw, ServerOff } from 'lucide-react';
import type { Snapshot } from '@shared/schema';
import { useLive } from '../../hooks/useLive';
import { useUcet } from '../../ucty/ucet';
import { Button, cn, EmptyState, PageHeader, PinGate, usePinGate } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { DiteKarta } from './DiteKarta';
import { nadpisDne, seradKarty } from './model';
import { Pas } from './Pas';
import { klicKarty, useDnes } from './useDnes';

function Hlavicka({ den }: { den?: string }) {
  return (
    <div className="flex flex-col gap-3">
      <PageHeader title="Dnes" description={den ? nadpisDne(den) : 'Denní souhrn rozhovorů s Hugem.'} />
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Lock className="h-4 w-4 shrink-0 text-text-muted" aria-hidden />
        Citlivá data — jen pro zdravotnický personál.
      </p>
    </div>
  );
}

function Obsah({ snapshot, onDen }: { snapshot: Snapshot; onDen: (den: string | undefined) => void }) {
  // zamčením se obsah odpojí, takže data dětí nezůstanou ani v paměti obrazovky
  const { vyprsela } = usePinGate();
  const { data, chyba, generovane, chybyKaret, nacist, pregenerovat } = useDnes(snapshot, vyprsela);
  const karty = useMemo(() => seradKarty(data?.karty ?? []), [data]);

  const den = data?.den;
  useEffect(() => {
    onDen(den);
    return () => onDen(undefined);
  }, [den, onDen]);

  const znovu = (
    <Button icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={() => void nacist()}>
      Zkusit znovu
    </Button>
  );

  if (!data) {
    return chyba ? (
      <EmptyState icon={<ServerOff className="h-6 w-6" />} title="Dnešní souhrn se nepodařilo načíst" text={chyba} action={znovu} />
    ) : (
      <p role="status" className="py-20 text-center text-text-muted">Načítám dnešní souhrn…</p>
    );
  }

  return (
    <>
      {karty.length > 0 || data.pas.deti > 0 ? <Pas pas={data.pas} /> : null}

      {karty.length === 0 ? (
        <EmptyState
          icon={<MessagesSquare className="h-6 w-6" />}
          title="Dnes tu zatím není žádný souhrn"
          text="Karta dítěte se objeví, jakmile si dnes popovídá s Hugem. Stav medvídků zkontrolujete v Přehledu."
          action={
            <Link
              to="/"
              className={cn('inline-flex items-center justify-center rounded font-semibold', BUTTON_SIZE.md, BUTTON_VARIANT.primary)}
            >
              Otevřít Přehled
            </Link>
          }
        />
      ) : (
        <ul className="flex flex-col gap-6">
          {karty.map((k) => {
            const id = klicKarty(data.den, k);
            const pokus = chybyKaret[id];
            return (
              <li key={id}>
                <DiteKarta
                  karta={k}
                  generujiTady={generovane.has(id)}
                  chyba={pokus?.souhrnZ === k.souhrn?.vygenerovano ? pokus?.text : undefined}
                  onPregenerovat={() => void pregenerovat(k)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function DnesScreen() {
  const [den, setDen] = useState<string>();
  const { snapshot, spojeni } = useLive();
  const { uzivatel, zamceno } = useUcet();
  // Při předání zrušíme celý obsah včetně probíhajících dotazů ještě před vykreslením.
  const klic = JSON.stringify([uzivatel?.id, uzivatel?.role, uzivatel?.oddeleni, snapshot?.zarizeni.map((d) =>
    [d.id, snapshot.navstevy?.[d.id]?.id ?? null, d.oddeleni, d.CHILD_NAME, d.CHILD_AGE, d.PROCEDURE])]);
  return (
    <div className="flex flex-col gap-6">
      <Hlavicka den={den} />
      <PinGate titulek="Souhrn dne je jen pro zdravotnický personál">
        {snapshot && !snapshot.zamceno && uzivatel && !zamceno && spojeni === 'pripojeno' ? (
          <Obsah key={klic} snapshot={snapshot} onDen={setDen} />
        ) : (
          <p role="status" className="py-20 text-center text-text-muted">
            {spojeni === 'odpojeno' ? 'Spojení se přerušilo. Po připojení načteme aktuální návštěvy.' : 'Ověřuji aktuální návštěvy…'}
          </p>
        )}
      </PinGate>
    </div>
  );
}
