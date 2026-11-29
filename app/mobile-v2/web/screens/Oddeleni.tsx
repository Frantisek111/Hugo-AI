/**
 * Hlavní obrazovka: medvídci oddělení. Nahoře děti, které medvídka právě mají (to sestra hledá nejčastěji),
 * pak volní medvídci připravení k vydání a nakonec ti, kteří nejsou dostupní.
 */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, UserPlus } from 'lucide-react';
import type { Device, Snapshot } from '@shared/schema';
import { KROK_POPIS } from '@shared/protokol';
import { useLive } from '@client/hooks/useLive';
import { useRole } from '@client/hooks/useRole';
import { pohledZarizeni, videnoText, type PohledZarizeni } from '@client/lib/zarizeni';
import { kodJazyka, stitekStrachu, strachTon } from '@client/vysetreni/model';
import { slozitVysetreni } from '@client/vysetreni/useVysetreni';
import { let_, nastavitOddeleni, useTed, useVybraneOddeleni } from '../lib/stav';
import { Kruh, List, Tlacitko } from '../ui/prvky';
import { Pruhy } from './Volani';
import { VydatList } from './Vydat';

export const stavKruhu = (p: PohledZarizeni) => (p.stav === 'chyba' ? 'chyba' : p.stav === 'online' ? 'online' : 'offline');
export const mluvi = (p: PohledZarizeni) => p.vRozhovoru || ['mluví', 'poslouchá', 'přemýšlí'].includes(p.spojeni?.stav ?? '');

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

/** Povolená oddělení: správce všechna, sestra jen svoje. */
export function useOddeleniUzivatele(snapshot: Snapshot | null): string[] {
  const { spravce, oddeleni } = useRole();
  const vsechna = snapshot?.nastaveni.oddeleni ?? [];
  return spravce ? vsechna : vsechna.filter((o) => oddeleni.includes(o));
}

function RadekUDitete({ p, snapshot, ted }: { p: PohledZarizeni; snapshot: Snapshot; ted: number }) {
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
        <span>{[p.device.nazev, p.device.umisteni].filter(Boolean).join(', ')}</span>
        <span className="stitky">
          {v ? <span className="stitek">{v.vysetreniText}</span> : null}
          {v?.faze ? <span className="stitek" data-ton={posledni ? 'go' : 'brand'}>{posledni ? 'Hotovo' : KROK_POPIS[v.faze]}</span> : null}
          {strach ? <span className="stitek" data-ton={v?.po != null ? (strachTon(v.po) === 'ok' ? 'go' : strachTon(v.po) === 'warn' ? 'ask' : 'err') : undefined}>{strach}</span> : null}
          {jazyk ? <span className="stitek">{jazyk}</span> : null}
          {p.stav === 'offline' ? <span className="stitek" data-ton="err">Offline {videnoText(p, ted)}</span> : null}
          {chyba ? <span className="stitek" data-ton="ask">{chyba}</span> : null}
        </span>
      </span>
      <ChevronRight className="chevron" aria-hidden />
    </Link>
  );
}

function RadekVolny({ p, onVydat }: { p: PohledZarizeni; onVydat: () => void }) {
  return (
    <div className="medvidek" style={{ paddingRight: '0.75rem' }}>
      <Link to={`/medvidek/${encodeURIComponent(p.device.id)}`} style={{ display: 'contents', color: 'inherit', textDecoration: 'none' }}>
        <Kruh nazev={p.device.nazev} stav={stavKruhu(p)} mluvi={mluvi(p)} />
        <span className="medvidek-text">
          <b>{p.device.nazev}</b>
          <span>{p.device.umisteni || 'Bez místnosti'}</span>
        </span>
      </Link>
      <Tlacitko male varianta="primarni" ikona={<UserPlus aria-hidden size={18} />} onClick={onVydat} aria-label={`Vydat dítěti: ${p.device.nazev}`}>
        Vydat
      </Tlacitko>
    </div>
  );
}

function RadekNedostupny({ p, ted }: { p: PohledZarizeni; ted: number }) {
  return (
    <Link className="medvidek" to={`/medvidek/${encodeURIComponent(p.device.id)}`}>
      <Kruh nazev={p.device.nazev} stav={stavKruhu(p)} />
      <span className="medvidek-text">
        <b>{p.device.nazev}</b>
        <span>
          {p.stav === 'chyba' ? 'Chyba medvídka' : p.stav === 'neznamy' ? 'Nespárovaný' : `Offline, naposledy ${videnoText(p, ted)}`}
          {p.device.umisteni ? `, ${p.device.umisteni}` : ''}
        </span>
      </span>
      <ChevronRight className="chevron" aria-hidden />
    </Link>
  );
}

export function HlavaOddeleni() {
  const { snapshot, spojeni } = useLive();
  const povolena = useOddeleniUzivatele(snapshot);
  const oddeleni = useVybraneOddeleni(povolena);
  const [vyber, setVyber] = useState(false);
  const muzeVybrat = povolena.length > 1;
  const nazev = oddeleni || (povolena.length === 1 ? povolena[0] : 'Všechna oddělení');
  const pocet = snapshot?.zarizeni.filter((d) => !oddeleni || d.oddeleni === oddeleni).length ?? 0;
  return (
    <header className="top">
      <button type="button" className="top-ward" onClick={() => muzeVybrat && setVyber(true)} disabled={!muzeVybrat} aria-haspopup={muzeVybrat ? 'dialog' : undefined}>
        <strong>
          <span>{nazev}</span>
          {muzeVybrat ? <ChevronDown aria-hidden size={20} /> : null}
        </strong>
        <small>{snapshot ? `${pocet} ${pocet === 1 ? 'medvídek' : pocet >= 2 && pocet <= 4 ? 'medvídci' : 'medvídků'}` : 'Načítám'}</small>
      </button>
      <span className="live" data-stav={spojeni} role="status">
        <i aria-hidden />
        {spojeni === 'pripojeno' ? 'Živě' : spojeni === 'pripojuji' ? 'Připojuji' : 'Bez spojení'}
      </span>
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
    </header>
  );
}

export default function OddeleniScreen() {
  const { snapshot } = useLive();
  const povolena = useOddeleniUzivatele(snapshot);
  const oddeleni = useVybraneOddeleni(povolena);
  const ted = useTed(30_000);
  const [vydat, setVydat] = useState<{ otevreno: boolean; id: string | null }>({ otevreno: false, id: null });

  const skupiny = useMemo(() => {
    if (!snapshot) return null;
    const pohledy = snapshot.zarizeni.filter((d) => !oddeleni || d.oddeleni === oddeleni).map((d) => pohledZarizeni(d, snapshot));
    const podleMista = (a: PohledZarizeni, b: PohledZarizeni) => a.device.umisteni.localeCompare(b.device.umisteni, 'cs', { numeric: true }) || a.device.nazev.localeCompare(b.device.nazev, 'cs');
    return {
      uDeti: pohledy.filter((p) => p.vydan).sort(podleMista),
      volni: pohledy.filter((p) => !p.vydan && p.stav === 'online').sort(podleMista),
      nedostupni: pohledy.filter((p) => !p.vydan && p.stav !== 'online').sort(podleMista),
      vsech: pohledy.length,
    };
  }, [snapshot, oddeleni]);

  return (
    <>
      <HlavaOddeleni />
      <main className="screen" id="obsah">
        <Pruhy />
        {!skupiny || !snapshot ? (
          <p className="muted" role="status">Načítám medvídky…</p>
        ) : skupiny.vsech === 0 ? (
          <div className="prazdno">
            <h3>Tady zatím není žádný medvídek</h3>
            <p>Nové medvídky páruje správce na počítači HUGO Centra. Pak se tu objeví sami.</p>
          </div>
        ) : (
          <>
            <section className="sekce" aria-labelledby="s-deti">
              <h2 id="s-deti">U dětí <span className="num">{skupiny.uDeti.length}</span></h2>
              {skupiny.uDeti.length === 0 ? (
                <div className="prazdno">
                  <h3>Žádný medvídek není u dítěte</h3>
                  <p>{skupiny.volni.length > 0 ? 'Vyberte volného medvídka níže a vydejte ho dítěti.' : 'Až bude některý medvídek připojený, půjde vydat dítěti.'}</p>
                  {skupiny.volni.length > 0 ? (
                    <Tlacitko varianta="primarni" ikona={<UserPlus aria-hidden />} onClick={() => setVydat({ otevreno: true, id: null })}>Vydat dítěti</Tlacitko>
                  ) : null}
                </div>
              ) : (
                <ul className="seznam">
                  {skupiny.uDeti.map((p) => <li key={p.device.id}><RadekUDitete p={p} snapshot={snapshot} ted={ted} /></li>)}
                </ul>
              )}
            </section>

            {skupiny.volni.length > 0 ? (
              <section className="sekce" aria-labelledby="s-volni">
                <h2 id="s-volni">Volní <span className="num">{skupiny.volni.length}</span></h2>
                <ul className="seznam">
                  {skupiny.volni.map((p) => <li key={p.device.id}><RadekVolny p={p} onVydat={() => setVydat({ otevreno: true, id: p.device.id })} /></li>)}
                </ul>
              </section>
            ) : null}

            {skupiny.nedostupni.length > 0 ? (
              <section className="sekce" aria-labelledby="s-nedostupni">
                <h2 id="s-nedostupni">Nedostupní <span className="num">{skupiny.nedostupni.length}</span></h2>
                <ul className="seznam">
                  {skupiny.nedostupni.map((p) => <li key={p.device.id}><RadekNedostupny p={p} ted={ted} /></li>)}
                </ul>
              </section>
            ) : null}
          </>
        )}
      </main>
      <VydatList otevreno={vydat.otevreno} zarizeniId={vydat.id} onZavrit={() => setVydat({ otevreno: false, id: null })} />
    </>
  );
}
