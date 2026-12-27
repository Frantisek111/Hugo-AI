import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, RefreshCw, UserPlus } from 'lucide-react';
import type { PrehledDomova, UcetRodiceSestra, Zapujcka } from '@shared/domov';
import { useLive } from '../../hooks/useLive';
import { useOddeleni } from '../../hooks/useOddeleni';
import { useRole } from '../../hooks/useRole';
import { datumCas } from '../../lib/format';
import { Banner, Button, EmptyState, IconButton, Skeleton, StatusDot } from '../../ui';
import { Hledat } from '../Navstevy/Hledat';
import { ceskyDen, pristupRodicu, rozpis, type Radek } from './model';
import { Predani } from './Predani';
import { NovyUcet, SpravaUctu } from './SpravaUctu';
import { useDomov } from './useDomov';

type Volba =
  | { typ: 'novy' }
  | { typ: 'pristup'; ucet: UcetRodiceSestra }
  | { typ: 'predani'; ucet: UcetRodiceSestra; zapujcka?: Zapujcka };

export default function RodiceScreen() {
  const { oddeleni } = useOddeleni();
  return <ZapujckyOddeleni key={oddeleni} oddeleni={oddeleni} />;
}

function ZapujckyOddeleni({ oddeleni }: { oddeleni: string }) {
  const [volba, setVolba] = useState<Volba>();
  const [dotaz, setDotaz] = useState('');
  const zavrit = useCallback(() => setVolba(undefined), []);
  const { stav, obnovit, pridat, nacitam, chyba } = useDomov(Boolean(volba));
  const { snapshot, spojeni } = useLive();
  const role = useRole();
  const moznosti = (role.spravce ? snapshot?.nastaveni.oddeleni ?? [] : role.oddeleni)
    .filter((o) => !oddeleni || oddeleni === o);
  const overeno = Boolean(snapshot && stav && !chyba && spojeni === 'pripojeno');
  const dostupne = stav && overeno && pristupRodicu(stav.pristup);
  const radky = useMemo(() => stav && rozpis(stav, oddeleni, dotaz), [stav, oddeleni, dotaz]);
  const zpet = { pathname: '/', search: oddeleni ? '?oddeleni=' + encodeURIComponent(oddeleni) : '' };
  const kontrola = useCallback(() => {
    setVolba(undefined);
    setDotaz('');
    void obnovit();
  }, [obnovit]);
  const okno = stav && { stav, overeno, obnovit, zavrit, kontrola };
  const seznam = stav && { stav, overeno, vybrat: setVolba };

  return (
    <div className="flex flex-col gap-5 [overflow-wrap:anywhere]">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link to={zpet} aria-label="Zpět na medvídky" title="Zpět na medvídky"
            className="inline-flex min-h-9 min-w-9 shrink-0 items-center justify-center rounded text-text-muted hover:bg-surface-2 hover:text-text coarse:min-h-11 coarse:min-w-11">
            <ArrowLeft aria-hidden className="h-5 w-5" />
          </Link>
          <h1 className="text-2xl font-semibold">Zápůjčky domů</h1>
          <IconButton label="Obnovit zápůjčky" icon={<RefreshCw className="h-4 w-4" />} disabled={nacitam} onClick={() => void obnovit()} />
        </div>
        <div className="flex w-full min-w-0 flex-wrap items-center gap-3 sm:w-auto">
          {Boolean(stav?.ucty.length || dotaz) && <Hledat hodnota={dotaz} zmenit={setDotaz} popis="Dítě, rodič nebo medvídek" />}
          <Button icon={<UserPlus className="h-4 w-4" aria-hidden />} variant="primary"
            disabled={!dostupne || !moznosti.length} onClick={() => setVolba({ typ: 'novy' })}>Nový účet rodiče</Button>
        </div>
      </header>

      {chyba ? <Banner tone="danger" action={<Button onClick={() => void obnovit()} disabled={nacitam}>Zkusit znovu</Button>}>
        Přehled se nepodařilo aktualizovat. {chyba}</Banner>
        : spojeni !== 'pripojeno' ? <Banner tone="warn">Čekáme na spojení s Centrem. Údaje se mohly změnit.</Banner>
        : stav?.pristup === 'vypnuto' ? <Banner tone="neutral">Přístup pro rodiče není nastavený. Požádejte správce Centra. Vrácení medvídků je dál dostupné.</Banner>
        : stav?.pristup === 'odpojeno' ? <Banner tone="warn">Spojení s aplikací rodičů se přerušilo. Stále můžete přijmout vráceného medvídka nebo odhlásit telefon.</Banner>
        : stav?.pristup === 'zkouska' ? <p className="text-sm text-text-muted">Zkušební provoz. Používejte pouze smyšlené údaje.</p> : null}
      {!stav && !chyba && <div role="status" aria-label="Načítám zápůjčky"><Skeleton className="h-28" /></div>}
      {radky && seznam && (radky.zapujcene.length || radky.bezMedvidka.length ? <>
        <Seznam {...seznam} title="Zapůjčení medvídci" radky={radky.zapujcene} />
        <Seznam {...seznam} title="Účty bez medvídka" radky={radky.bezMedvidka} />
      </> : dotaz.trim() ? <EmptyState title="Hledání nemá žádné výsledky" action={<Button onClick={() => setDotaz('')}>Zrušit hledání</Button>} />
        : <EmptyState title="Zatím tu nejsou žádné zápůjčky" text={moznosti.length
          ? 'Před první zápůjčkou založte rodiči účet. Jakmile si rodič aktivuje telefon, můžete vybrat medvídka a domluvit datum vrácení.'
          : 'Nejdřív v nastavení přidejte oddělení.'} />)}

      {okno && volba?.typ === 'novy' && <NovyUcet {...okno} oddeleni={moznosti}
        vytvoreno={(ucet) => {
          pridat(ucet);
          setDotaz('');
          setVolba({ typ: 'pristup', ucet });
        }} />}
      {okno && volba?.typ === 'pristup' && <SpravaUctu {...okno} ucet={volba.ucet} />}
      {okno && volba?.typ === 'predani' && <Predani {...okno} ucet={volba.ucet} zapujcka={volba.zapujcka} />}
    </div>
  );
}

function Seznam({ title, radky, stav, overeno, vybrat }: {
  title: string; radky: Radek[]; stav: PrehledDomova; overeno: boolean; vybrat: (v: Volba) => void;
}) {
  if (!radky.length) return null;
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold">{title} <span className="num ml-1 font-normal text-text-muted">{radky.length}</span></h2>
      <ul className="divide-y divide-border rounded-lg border border-border bg-surface-1">
        {radky.map(({ ucet: u, zapujcka: z, rozliseni }) => {
          const popis = [u.dite, u.jmeno, u.oddeleni, rozliseni].filter(Boolean).join(', ');
          const ucetText = u.pripojen || u.aktivace_do ? 'Správa účtu' : 'Aktivovat telefon';
          const datum = z && (z.vyprsela ? 'Po termínu' : z.den === stav.dnes ? 'Vrátit dnes' : 'Vrátit do');
          return (
            <li key={u.id} className="grid items-center gap-3 p-4 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.15fr)] xl:gap-6">
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <h3 className="text-base font-semibold">{u.dite}</h3>
                <p>{u.jmeno}</p>
                <p className="text-sm text-text-muted">{u.oddeleni}</p>
                {rozliseni && <p className="text-sm font-medium text-warn-ink">{rozliseni}</p>}
              </div>
              <div className="flex flex-col gap-1">
                {z ? <>
                  <p className="font-medium">{z.nazev}</p>
                  <p className={z.vyprsela ? 'num font-medium text-warn-ink' : 'num'}>
                    {datum}{z.vyprsela || z.den === stav.dnes ? ' · ' : ' '}<time dateTime={z.den} className="whitespace-nowrap">{ceskyDen(z.den)}</time>
                  </p>
                  <p className="text-sm text-text-muted">{!z.online ? 'Medvídek je odpojený' : z.pripraven ? 'Medvídek je v klidu' : 'Medvídek je připojený'}</p>
                </> : u.zarizeni && <p className="text-warn-ink">Zápůjčku nelze ověřit. Obraťte se na správce.</p>}
                {u.zamceno_do ? <p className="font-medium text-warn-ink">Telefon zamčený do <time dateTime={u.zamceno_do}>{datumCas(u.zamceno_do)}</time></p>
                  : (!z || !u.pripojen) && <StatusDot tone={u.pripojen ? 'ok' : u.aktivace_do ? 'info' : 'offline'}
                    text={u.pripojen ? 'Telefon aktivní' : u.aktivace_do ? 'Čeká na aktivaci' : 'Telefon neaktivní'} />}
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                <Button aria-label={ucetText + ' – ' + popis} variant={u.pripojen ? 'ghost' : 'secondary'} disabled={!overeno}
                  onClick={() => vybrat({ typ: 'pristup', ucet: u })}>{ucetText}</Button>
                {z ? <Button aria-label={'Převzít zpět – ' + z.nazev + ', ' + popis} disabled={!overeno}
                  onClick={() => vybrat({ typ: 'predani', ucet: u, zapujcka: z })}>Převzít zpět</Button>
                  : !u.zarizeni && u.pripojen && <Button aria-label={'Půjčit domů – ' + popis} disabled={!overeno || !pristupRodicu(stav.pristup) || Boolean(u.zamceno_do)}
                    onClick={() => vybrat({ typ: 'predani', ucet: u })}>Půjčit domů</Button>}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
