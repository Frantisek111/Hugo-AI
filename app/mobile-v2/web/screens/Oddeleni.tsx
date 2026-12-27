/**
 * Hlavní obrazovka: medvídci oddělení. Nahoře děti, které medvídka právě mají (to sestra hledá nejčastěji),
 * pak volní medvídci připravení k vydání a nakonec ti, kteří nejsou dostupní.
 */
import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, Check, ChevronDown, ChevronRight, Search, X } from 'lucide-react';
import type { Device, Snapshot } from '@shared/schema';
import { KROK_POPIS } from '@shared/protokol';
import type { Spojeni } from '@client/hooks/useLive';
import { usePredani } from '@client/hooks/usePredani';
import { videnoText, type PohledZarizeni } from '@client/lib/zarizeni';
import { bezDiakritiky } from '@client/screens/Zarizeni/model';
import { kodJazyka, stitekStrachu, strachTon } from '@client/vysetreni/model';
import { slozitVysetreni } from '@client/vysetreni/useVysetreni';
import { let_, nastavitOddeleni, useTed, useVybraneOddeleni, useZpet } from '../lib/stav';
import { duvodNedostupnosti, mluvi, porovnatMisto, useMedvidci, volny } from '../lib/medvidci';
import { Kruh, List, StavPredani, Tlacitko } from '../ui/prvky';
import { Pruhy } from './Volani';
import { VydatList } from './Vydat';

export const stavKruhu = (p: PohledZarizeni) => (p.stav === 'chyba' ? 'chyba' : p.stav === 'online' ? 'online' : 'offline');

export function diteText(d: Pick<Device, 'CHILD_NAME' | 'CHILD_AGE'>): string {
  const j = d.CHILD_NAME.trim() || 'Dítě bez jména';
  return d.CHILD_AGE ? `${j}, ${let_(d.CHILD_AGE)}` : j;
}

/** Krátká poslední chyba medvídka (rozpoznávání řeči, AI) – jen 60 s po vzniku, jako na počítači. */
export function chybaMedvidka(p: PohledZarizeni, ted: number): string | null {
  const ch = p.spojeni?.posledni_chyba;
  if (!ch || ted - new Date(ch.cas).getTime() > 60_000) return null;
  return ch.faze === 'stt' ? 'Rozpoznávání řeči má potíže' : ch.faze === 'llm' ? 'AI neodpovídá' : 'Medvídek hlásí chybu';
}

function RadekUDitete({ p, misto, snapshot, ted }: { p: PohledZarizeni; misto: string; snapshot: Snapshot; ted: number }) {
  const v = slozitVysetreni(snapshot, p.device.id);
  const strach = v ? stitekStrachu(v.pred, v.po) : null;
  const jazyk = kodJazyka(v?.jazyk);
  const chyba = chybaMedvidka(p, ted);
  const posledni = v?.faze != null && v.faze === v.kroky[v.kroky.length - 1];
  return (
    <Link className="medvidek" to={`/medvidek/${encodeURIComponent(p.device.id)}`}>
      <Kruh nazev={p.device.nazev} stav={stavKruhu(p)} mluvi={mluvi(p)} />
      <span className="medvidek-text">
        <b>{diteText(p.device)}</b>
        <span>{[p.device.nazev, misto].filter(Boolean).join(', ')}</span>
        <span className="stitky">
          {v ? <span className="stitek">{v.vysetreniText}</span> : null}
          {v?.navsteva?.plan?.text ? <span className="stitek">Statečný plán</span> : null}
          {v?.faze ? <span className="stitek" data-ton={posledni ? 'go' : 'brand'}>{posledni ? 'Hotovo' : KROK_POPIS[v.faze]}</span> : null}
          {strach ? <span className="stitek" data-ton={v?.po != null ? (strachTon(v.po) === 'ok' ? 'go' : strachTon(v.po) === 'warn' ? 'ask' : 'err') : undefined}>{strach}</span> : null}
          {jazyk ? <span className="stitek">{jazyk}</span> : null}
          {p.spojeni?.nepotvrzeno ? <span className="stitek" data-ton="ask">{p.stavText}</span>
            : p.stav === 'offline' ? <span className="stitek" data-ton="err">Odpojený, naposledy {videnoText(p, ted)}</span> : null}
          {chyba ? <span className="stitek" data-ton="ask">{chyba}</span> : null}
        </span>
      </span>
      <ChevronRight className="chevron" aria-hidden />
    </Link>
  );
}

function RadekVolny({ p, misto, onVydat }: { p: PohledZarizeni; misto: string; onVydat: () => void }) {
  return (
    <div className="medvidek volny">
      <Link to={`/medvidek/${encodeURIComponent(p.device.id)}`} className="volny-detail">
        <Kruh nazev={p.device.nazev} stav={stavKruhu(p)} mluvi={mluvi(p)} />
        <span className="medvidek-text">
          <b>{p.device.nazev}</b>
          <span>{misto || 'Bez místnosti'}</span>
        </span>
      </Link>
      <Tlacitko male onClick={onVydat} aria-label={`Vydat dítěti: ${p.device.nazev}`}>
        Vydat
      </Tlacitko>
    </div>
  );
}

function RadekNedostupny({ p, misto, ted, pripojeno, ceka }: {
  p: PohledZarizeni; misto: string; ted: number; pripojeno: boolean; ceka: boolean;
}) {
  if (ceka) return (
    <div className="medvidek">
      <Kruh nazev={p.device.nazev} stav={pripojeno ? stavKruhu(p) : 'offline'} />
      <span className="medvidek-text">
        <b>{p.device.nazev}</b>
        <span>{pripojeno ? 'Čekáme na aktuální přehled' : 'Čekám na spojení s Centrem'}</span>
        {misto ? <span>{misto}</span> : null}
      </span>
    </div>
  );
  return (
    <Link className="medvidek" to={`/medvidek/${encodeURIComponent(p.device.id)}`}>
      <Kruh nazev={p.device.nazev} stav={pripojeno ? stavKruhu(p) : 'offline'} mluvi={pripojeno && mluvi(p)} />
      <span className="medvidek-text">
        <b>{p.device.nazev}</b>
        <span>
          {duvodNedostupnosti(p, pripojeno)}
          {pripojeno && p.stav === 'offline' && p.videnoNaposled ? `, naposledy ${videnoText(p, ted)}` : ''}
        </span>
        {misto ? <span>{misto}</span> : null}
      </span>
      <ChevronRight className="chevron" aria-hidden />
    </Link>
  );
}

function HlavaOddeleni({ spojeni, povolena, oddeleni, pocet }: {
  spojeni: Spojeni; povolena: string[]; oddeleni: string; pocet?: number;
}) {
  const [vyber, setVyber] = useState(false);
  const muzeVybrat = povolena.length > 1;
  const nazev = oddeleni || (povolena.length === 1 ? povolena[0] : 'Všechna oddělení');
  return (
    <>
      <header className="top">
        <button type="button" className="top-ward" onClick={() => muzeVybrat && setVyber(true)} disabled={!muzeVybrat} aria-haspopup={muzeVybrat ? 'dialog' : undefined}>
          <strong>
            <span>{nazev}</span>
            {muzeVybrat ? <ChevronDown aria-hidden size={20} /> : null}
          </strong>
          <small>{pocet != null ? `${pocet} ${pocet === 1 ? 'medvídek' : pocet >= 2 && pocet <= 4 ? 'medvídci' : 'medvídků'}` : 'Načítám'}</small>
        </button>
        <span className="live" data-stav={spojeni} role="status">
          <i aria-hidden />
          {spojeni === 'pripojeno' ? 'Živě' : spojeni === 'pripojuji' ? 'Připojuji' : 'Bez spojení'}
        </span>
      </header>
      <List otevreno={vyber} onZavrit={() => setVyber(false)} nadpis="Oddělení" popis="Seznam medvídků i počítadla se omezí na vybrané oddělení. Přivolání chodí ze všech vašich oddělení.">
        <div className="moznosti">
          {['', ...povolena].map((o) => (
            <button key={o || 'vse'} type="button" aria-pressed={o === oddeleni} onClick={() => { nastavitOddeleni(o); setVyber(false); }}>
              <span>{o || 'Všechna moje oddělení'}</span>
              {o === oddeleni ? <Check aria-hidden /> : null}
            </button>
          ))}
        </div>
      </List>
    </>
  );
}

export default function OddeleniScreen() {
  const { snapshot, medvidci, povolena, pripojeno, spojeni } = useMedvidci();
  const ted = useTed(30_000);
  const oddeleni = useVybraneOddeleni(povolena);
  const seznam = useMemo(() => medvidci
    .filter((p) => !oddeleni || p.device.oddeleni === oddeleni)
    .sort((a, b) => porovnatMisto(a.device, b.device)), [medvidci, oddeleni]);

  return (
    <>
      <HlavaOddeleni spojeni={spojeni} povolena={povolena} oddeleni={oddeleni} pocet={snapshot ? seznam.length : undefined} />
      <main className="screen" id="obsah">
        <Pruhy />
        {!snapshot ? (
          <p className="muted" role="status">Načítám medvídky…</p>
        ) : !seznam.length ? (
          <div className="prazdno">
            <h3>Tady zatím není žádný medvídek</h3>
            <p>Nové medvídky páruje správce na počítači HUGO Centra. Pak se tu objeví sami.</p>
          </div>
        ) : (
          <Seznam key={oddeleni} oddeleni={oddeleni} seznam={seznam} snapshot={snapshot} pripojeno={pripojeno} ted={ted} />
        )}
      </main>
    </>
  );
}

/** Dotaz i výběr patří jen otevřenému oddělení. Zámek nebo změna účtu odpojí celou obrazovku. */
function Seznam({ seznam, snapshot, oddeleni, pripojeno, ted }: {
  seznam: PohledZarizeni[]; snapshot: Snapshot; oddeleni: string; pripojeno: boolean; ted: number;
}) {
  const [vydat, setVydat] = useState<{ id: string | null } | null>(null);
  const predani = usePredani(seznam);
  const [dotaz, setDotaz] = useState('');
  const pole = useRef<HTMLInputElement>(null);
  useZpet(!!dotaz, () => setDotaz(''));
  function vymazat() {
    setDotaz('');
    pole.current?.focus();
  }

  const slova = bezDiakritiky(dotaz).split(/\s+/).filter(Boolean);
  const hledam = slova.length > 0;
  const vysledky = hledam ? seznam.filter(({ device: d }) => {
    const text = bezDiakritiky([d.nazev, d.CHILD_NAME, d.umisteni, d.oddeleni].join(' '));
    return slova.every((s) => text.includes(s));
  }) : seznam;
  const ceka = (p: PohledZarizeni) => predani.blokovane.has(p.device.id);
  const uDeti = vysledky.filter((p) => p.vydan && !ceka(p));
  const volni = pripojeno ? vysledky.filter((p) => volny(p) && !ceka(p)) : [];
  const nedostupni = vysledky.filter((p) => ceka(p) || (!p.vydan && (!pripojeno || !volny(p))));
  const misto = ({ device: d }: PohledZarizeni) => [d.umisteni, !oddeleni && d.oddeleni].filter(Boolean).join(', ');

  return (
    <>
      <StavPredani predani={predani} />
      <div className="hledani-oddeleni">
        <div className="hledani-pole">
          <Search size={20} aria-hidden />
          <input
            ref={pole} type="search" aria-label="Hledat medvídka, dítě nebo místnost" placeholder="Dítě, medvídek, pokoj"
            autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
            value={dotaz} onChange={(e) => setDotaz(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') vymazat();
              if (e.key === 'Enter') e.currentTarget.blur();
            }}
          />
          {dotaz ? <button type="button" aria-label="Vymazat hledání" onClick={vymazat}><X size={20} aria-hidden /></button> : null}
        </div>
        <p className="muted num" role="status">{hledam ? `Nalezeno ${vysledky.length} z ${seznam.length}` : ''}</p>
      </div>

      {hledam && !vysledky.length ? (
        <div className="prazdno">
          <h3>Žádný medvídek neodpovídá hledání</h3>
          <Tlacitko onClick={vymazat}>Zobrazit všechny</Tlacitko>
        </div>
      ) : null}

      {!hledam || uDeti.length > 0 ? (
        <section className="sekce" aria-labelledby="s-deti">
          <h2 id="s-deti">U dětí <span className="num">{uDeti.length}</span></h2>
          {uDeti.length === 0 ? (
            <p className="u-deti-prazdno">{volni.length > 0 ? 'Při vydání vyberte návštěvu nebo zadejte nové dítě.' : 'Teď není žádný medvídek k vydání.'}</p>
          ) : (
            <ul className="seznam">
              {uDeti.map((p) => <li key={p.device.id}><RadekUDitete p={p} misto={misto(p)} snapshot={snapshot} ted={ted} /></li>)}
            </ul>
          )}
        </section>
      ) : null}

      {volni.length > 0 ? (
        <section className="sekce" aria-labelledby="s-volni">
          <h2 id="s-volni">Volní <span className="num">{volni.length}</span></h2>
          {!hledam ? <Tlacitko varianta="primarni" ikona={<CalendarDays aria-hidden size={20} />} onClick={() => setVydat({ id: null })}>Vydat k návštěvě</Tlacitko> : null}
          <ul className="seznam">
            {volni.map((p) => <li key={p.device.id}><RadekVolny p={p} misto={misto(p)} onVydat={() => setVydat({ id: p.device.id })} /></li>)}
          </ul>
        </section>
      ) : null}

      {nedostupni.length > 0 ? (
        <section className="sekce" aria-labelledby="s-nedostupni">
          <h2 id="s-nedostupni">Nedostupní <span className="num">{nedostupni.length}</span></h2>
          <ul className="seznam">
            {nedostupni.map((p) => <li key={p.device.id}><RadekNedostupny p={p} misto={misto(p)} ted={ted} pripojeno={pripojeno} ceka={ceka(p)} /></li>)}
          </ul>
        </section>
      ) : null}
      {vydat ? <VydatList otevreno predani={predani} zarizeniId={vydat.id} oddeleni={oddeleni} onZavrit={() => setVydat(null)} /> : null}
    </>
  );
}
