/** Obrazovka „Dnes": pás oddělení a předávací list pro každé dítě, které dnes mluvilo s Hugem. */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, MessagesSquare, RefreshCw, ServerOff } from 'lucide-react';
import { relace } from '../../api';
import { Banner, Button, cn, EmptyState, PageHeader } from '../../ui';
import { BUTTON_SIZE, BUTTON_VARIANT } from '../../ui/Button';
import { DiteKarta } from './DiteKarta';
import { kratkyCas, nadpisDne, seradKarty } from './model';
import { Pas } from './Pas';
import { PinBrana } from './PinBrana';
import { useDnes } from './useDnes';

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

function Obsah({ onOdhlasen }: { onOdhlasen: () => void }) {
  const { data, chyba, nacteno, bezKlice, generovane, chybyKaret, nacist, pregenerovat } = useDnes(onOdhlasen);
  const karty = useMemo(() => seradKarty(data?.karty ?? []), [data]);

  const znovu = (
    <Button icon={<RefreshCw className="h-4 w-4" aria-hidden />} onClick={() => void nacist()}>
      Zkusit znovu
    </Button>
  );

  if (!data) {
    return (
      <>
        <Hlavicka />
        {chyba ? (
          <EmptyState icon={<ServerOff className="h-6 w-6" />} title="Dnešní souhrn se nepodařilo načíst" text={chyba} action={znovu} />
        ) : (
          <p role="status" className="py-20 text-center text-text-muted">Načítám dnešní souhrn…</p>
        )}
      </>
    );
  }

  return (
    <>
      <Hlavicka den={data.den} />

      {chyba ? (
        <Banner tone="warn" title="Údaje nemusí být aktuální" action={znovu}>
          {chyba}
          {nacteno ? ` Naposledy načteno v ${kratkyCas(nacteno.toISOString())}.` : ''}
        </Banner>
      ) : null}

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
          {karty.map((k) => (
            <li key={k.zarizeni}>
              <DiteKarta
                karta={k}
                bezKlice={bezKlice}
                generujiTady={generovane.has(k.zarizeni)}
                chyba={chybyKaret[k.zarizeni]}
                onPregenerovat={() => void pregenerovat(k.zarizeni, k.dite.jmeno.trim() || k.nazev)}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

export default function DnesScreen() {
  const [prihlasen, setPrihlasen] = useState(() => relace.get() !== null);

  // zamčením se obsah odpojí, takže data dětí nezůstanou ani v paměti obrazovky
  const zamknout = useCallback(() => {
    relace.set(null);
    setPrihlasen(false);
  }, []);

  // relace platí omezeně – na odloženém tabletu nesmí obsah zůstat viset
  useEffect(() => {
    if (!prihlasen) return;
    const zkontrolovat = () => {
      if (relace.get() === null) zamknout();
    };
    const t = window.setInterval(zkontrolovat, 15_000);
    document.addEventListener('visibilitychange', zkontrolovat);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', zkontrolovat);
    };
  }, [prihlasen, zamknout]);

  return (
    <div className="flex flex-col gap-6">
      {prihlasen ? (
        <Obsah onOdhlasen={zamknout} />
      ) : (
        <>
          <Hlavicka />
          <PinBrana onPrihlaseno={() => setPrihlasen(true)} />
        </>
      )}
    </div>
  );
}
