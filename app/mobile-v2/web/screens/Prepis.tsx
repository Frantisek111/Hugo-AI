/** Přepis rozhovoru jako konverzace: dítě vlevo, Hugo vpravo, prosby jantarově, důležité věty s pruhem. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, HandHelping } from 'lucide-react';
import { UROVEN_POPIS, type UlozenaUdalost } from '@shared/udalosti';
import type { Snapshot } from '@shared/schema';
import { api, ApiChyba } from '@client/api';
import { useLive, useSseEvent } from '@client/hooks/useLive';
import { obnovitUcet } from '@client/ucty/ucet';
import { prekladyDitete } from '@client/screens/Detail/Rozhovory/preklad';
import { Prepinac, Tlacitko } from '../ui/prvky';

type Radek = Extract<UlozenaUdalost, { typ: 'replika' | 'rozhovor_start' | 'rozhovor_konec' | 'upozorneni' }>;
const doPrepisu = (e: UlozenaUdalost): e is Radek =>
  e.typ === 'replika' || e.typ === 'rozhovor_start' || e.typ === 'rozhovor_konec' || (e.typ === 'upozorneni' && e.prosba === true);

const KDO = { dite: 'Dítě', hugo: 'Hugo', system: 'Systém', sestra: 'Sestra' } as const;
const hodiny = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
};

export default function PrepisScreen() {
  const { id = '' } = useParams();
  const { snapshot } = useLive();
  if (!snapshot) return <main className="screen"><p role="status">Ověřuji návštěvu…</p></main>;
  return <PrepisNavstevy key={id} id={id} snapshot={snapshot} />;
}

function PrepisNavstevy({ id, snapshot }: { id: string; snapshot: Snapshot }) {
  // Přepis se čte podle medvídka. Po jeho předání se další dítě nesmí otevřít samo.
  const navsteva = snapshot.navstevy?.[id]?.id;
  const [priOtevreni] = useState(navsteva);
  const device = snapshot.zarizeni.find((d) => d.id === id);
  if (!device || (!device.CHILD_NAME && !device.CHILD_AGE) || priOtevreni !== navsteva) {
    return (
      <main className="screen">
        <p role="status">Přepis už není dostupný.</p>
        <Link className="btn" to="/">Zpět na oddělení</Link>
      </main>
    );
  }
  return <Prepis id={id} nazev={device.nazev} />;
}

function Prepis({ id, nazev }: { id: string; nazev: string }) {
  const navigate = useNavigate();
  const { spojeni } = useLive();
  const [jenDulezite, setJenDulezite] = useState(false);
  const [radky, setRadky] = useState<Radek[] | null>(null);
  const [chyba, setChyba] = useState('');
  const obnovit = useRef<() => void>(() => {});
  const sledovat = useRef(true);

  useEffect(() => {
    let aktivni = true;
    let bezi = false;
    let znovu = false;
    let casovac: ReturnType<typeof setTimeout> | undefined;
    async function nacist() {
      bezi = true;
      znovu = false;
      try {
        const udalosti = await api.rozhovory(id, jenDulezite);
        if (!aktivni) return;
        setChyba('');
        setRadky(udalosti.filter(doPrepisu));
      } catch (e) {
        if (!aktivni) return;
        if (e instanceof ApiChyba && (e.status === 401 || e.status === 423)) void obnovitUcet();
        else setChyba(e instanceof ApiChyba ? e.message : 'Přepis se nepodařilo načíst.');
      } finally {
        bezi = false;
        if (znovu && aktivni) naplanovat();
      }
    }
    function naplanovat() {
      if (!aktivni) return;
      if (bezi) { znovu = true; return; }
      if (casovac !== undefined) return;
      casovac = setTimeout(() => { casovac = undefined; void nacist(); }, 150);
    }
    obnovit.current = naplanovat;
    setRadky(null);
    naplanovat();
    return () => { aktivni = false; clearTimeout(casovac); };
  }, [id, jenDulezite]);

  useSseEvent<{ zarizeni: string }>('rozhovor', ({ zarizeni }) => { if (zarizeni === id) obnovit.current(); });
  useEffect(() => { if (spojeni === 'pripojeno') obnovit.current(); }, [spojeni]);

  // nová věta: posunout dolů, jen když sestra zrovna nečte starší část
  useEffect(() => {
    const posun = () => { sledovat.current = window.innerHeight + window.scrollY >= document.body.scrollHeight - 48; };
    window.addEventListener('scroll', posun, { passive: true });
    return () => window.removeEventListener('scroll', posun);
  }, []);
  useLayoutEffect(() => {
    if (radky && sledovat.current) window.scrollTo({ top: document.body.scrollHeight });
  }, [radky]);

  const preklady = useMemo(() => prekladyDitete(radky ?? []), [radky]);

  return (
    <>
      <header className="top">
        <button type="button" className="back" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate(`/medvidek/${encodeURIComponent(id)}`))} aria-label="Zpět na medvídka">
          <ArrowLeft aria-hidden />
        </button>
        <span className="top-title">Přepis: {nazev}</span>
      </header>
      <main className="screen bez-tabu" id="obsah" style={{ gap: '1rem' }}>
        <p className="citlive">Citlivá data jen pro zdravotnický personál. Otevření přepisu je v záznamu činností.</p>
        <div className="karta" style={{ padding: '0.25rem 1rem' }}>
          <Prepinac zapnuto={jenDulezite} onZmena={setJenDulezite} popis="Věty, u kterých vzniklo upozornění.">Jen důležité</Prepinac>
        </div>
        {chyba ? (
          <div className="pruh spojeni" role="alert">
            <span style={{ flex: 1 }}>{chyba}</span>
            <Tlacitko male onClick={() => obnovit.current()}>Znovu</Tlacitko>
          </div>
        ) : null}
        {!radky && !chyba ? <p className="muted" role="status">Načítám přepis…</p> : null}
        {radky && radky.length === 0 ? (
          <div className="prazdno">
            <h3>{jenDulezite ? 'Nic důležitého' : 'Zatím žádný rozhovor'}</h3>
            <p>{jenDulezite ? 'U žádné věty dítěte nevzniklo upozornění.' : 'Až medvídek začne s dítětem mluvit, věty se tu objeví samy.'}</p>
          </div>
        ) : null}
        {radky && radky.length > 0 ? (
          <ol className="prepis" aria-label="Přepis rozhovoru">
            {radky.map((r) => {
              if (r.typ === 'upozorneni') {
                return (
                  <li key={r.id} className="bublina prosba">
                    <header><HandHelping aria-hidden size={14} /><b>Dítě prosí</b><time dateTime={r.cas}>{hodiny(r.cas)}</time></header>
                    <p style={{ fontWeight: 600 }}>{r.vzkaz?.trim() || r.popis}</p>
                    {r.citace?.trim() ? <p className="cesky">„{r.citace.trim()}“</p> : null}
                  </li>
                );
              }
              if (r.typ !== 'replika') {
                return <li key={r.id} className="predel">{r.typ === 'rozhovor_start' ? 'Začátek rozhovoru' : 'Konec rozhovoru'} v {hodiny(r.cas)}</li>;
              }
              const uroven = r.kdo === 'dite' ? r.uroven : undefined;
              const cesky = r.kdo === 'hugo' ? r.preklad?.trim() : r.kdo === 'dite' ? preklady.get(r.id) : undefined;
              return (
                <li key={r.id} className="bublina" data-kdo={r.kdo} data-uroven={uroven}>
                  <header>
                    <b>{KDO[r.kdo]}</b>
                    <time dateTime={r.cas}>{hodiny(r.cas)}</time>
                    {uroven ? <span className="stitek" data-ton={uroven === 'nalehave' ? 'err' : uroven === 'dulezite' ? 'ask' : 'brand'}>{UROVEN_POPIS[uroven]}</span> : null}
                  </header>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{r.text}</p>
                  {cesky ? <p className="cesky">Česky: {cesky}</p> : null}
                </li>
              );
            })}
          </ol>
        ) : null}
      </main>
    </>
  );
}
