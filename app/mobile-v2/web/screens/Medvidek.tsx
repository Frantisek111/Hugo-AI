/**
 * Jeden medvídek: u koho je, vyšetření krok za krokem, strach před a po, předání, zpráva dítěti a ovládání.
 * Hlavní akce (zahájit, další krok, vydat) je vždy dole pod palcem. Během vyšetření displej nezhasne.
 */
import { useEffect, useId, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Copy, LocateFixed, Minus, Play, Plus, RefreshCw, RotateCcw, Send, SkipForward, UserPlus } from 'lucide-react';
import { JAZYKY, JAZYK_DO, JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { api, ApiChyba } from '@client/api';
import { videnoText, type PohledZarizeni } from '@client/lib/zarizeni';
import { duvodNedostupnosti, mluvi, useMedvidci, volny } from '../lib/medvidci';
import { KROK_HLASITOSTI, omezitHlasitost, vyhodnotit } from '@client/screens/Zarizeni/model';
import { bodu, casSekundy, dalsiKrok, jeStrach, KROK_POPIS, popisCinnosti, stavKroku, strachTon, trvaniOsy, zmenaStrachu, casKroku } from '@client/vysetreni/model';
import { useKroky } from '@client/vysetreni/useKroky';
import { slozitVysetreni, type PohledVysetreni } from '@client/vysetreni/useVysetreni';
import { radkySouhrnu } from './predani';
import { nativni } from '../lib/native';
import { useTed } from '../lib/stav';
import { Kruh, List, Tlacitko, Volby, useOznam } from '../ui/prvky';
import { chybaMedvidka, diteText, stavKruhu } from './Oddeleni';
import { VydatList } from './Vydat';
import { Priprava } from './Priprava';

const dostupny = (p: PohledZarizeni) => !p.spojeni?.nepotvrzeno && (p.stav === 'online' || p.stav === 'chyba');

/* ------------------------------------------------------------------ hlava */

function Hlava({ p, v, dychani, pripojeno }: { p: PohledZarizeni; v: PohledVysetreni | null; dychani: boolean; pripojeno: boolean }) {
  const ted = useTed(30_000);
  const chyba = chybaMedvidka(p, ted);
  const stav = p.spojeni?.stav;
  const cinnost = stav === 'klid' ? !p.vRozhovoru : stav === 'mluví' || stav === 'poslouchá' || stav === 'přemýšlí';
  const stavText = p.spojeni?.nepotvrzeno ? p.stavText
    : p.stav === 'offline' && p.videnoNaposled ? `Odpojený, naposledy ${videnoText(p, ted)}`
    : p.stav === 'online' && cinnost ? popisCinnosti(stav) : duvodNedostupnosti(p, pripojeno);
  return (
    <section className="hlava-medvidka" aria-label="Medvídek">
      {dychani ? null : <Kruh nazev={p.device.nazev} stav={pripojeno ? stavKruhu(p) : 'offline'} mluvi={pripojeno && mluvi(p)} velky />}
      <div style={{ minWidth: 0 }}>
        <h1>{p.vydan ? diteText(p.device) : p.device.nazev}</h1>
        <p>{[p.vydan ? p.device.nazev : null, v && p.vydan ? v.vysetreniText : null, p.device.umisteni].filter(Boolean).join(', ')}</p>
        {pripojeno && p.vydan ? <p style={{ fontWeight: 600, color: p.stav === 'online' ? 'var(--brand-ink)' : 'var(--err-ink)' }}>{stavText}</p> : null}
        {chyba ? <p className="stitek" data-ton="ask" style={{ display: 'inline-block', marginTop: '0.25rem' }}>{chyba}</p> : null}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ vyšetření */

/** Kruh medvídka se při vpichu promění v dýchací kruh: 4 s nádech, 4 s výdech, slovo v kruhu jde s ním. */
function Dychani() {
  const [nadech, setNadech] = useState(true);
  const klid = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  useEffect(() => {
    if (klid) return;
    const t = window.setInterval(() => setNadech((n) => !n), 4000);
    return () => window.clearInterval(t);
  }, [klid]);
  return (
    <div className="dech" role="status" aria-label="Hugo vede dýchání: 4 sekundy nádech, 4 sekundy výdech">
      <div className="dech-kruh"><span aria-hidden>{klid ? 'Dýchej' : nadech ? 'Nádech' : 'Výdech'}</span></div>
      <p className="muted">Hugo vede dýchání, dýchejte s dítětem</p>
    </div>
  );
}

function HugoRika({ v, cinnost }: { v: PohledVysetreni; cinnost: string }) {
  // Živý snapshot už větu obsahuje. Otevření detailu nesmí samo číst citlivý přepis.
  const hugo = v.navsteva?.posledni_hugo;
  if (!hugo) return null;
  const cesky = hugo.preklad?.trim();
  return (
    <p className="hugo-rika" aria-live="polite">
      <b>{cinnost}</b>
      „{cesky || hugo.text}“
      {cesky ? <span className="muted" style={{ display: 'block', fontSize: 'var(--t-xs)', marginTop: '0.25rem' }}>Původně: {hugo.text}</span> : null}
    </p>
  );
}

function Kroky({ v, odesilam }: { v: PohledVysetreni; odesilam: string | null }) {
  const trvani = trvaniOsy(v.osa);
  return (
    <>
      <ol className="kroky" aria-label="Kroky vyšetření">
        {v.kroky.map((k) => {
          const stav = odesilam === k ? 'odesilam' : stavKroku(v.kroky, k, v.faze);
          const cas = casKroku(v.osa, k);
          return (
            <li key={k} className="krok" data-stav={stav} aria-current={stav === 'aktualni' ? 'step' : undefined}>
              <span className="krok-nazev">{KROK_POPIS[k]}</span>
              <span className="krok-cas num">{stav === 'odesilam' ? 'posílám…' : cas ? casSekundy(cas) : ''}</span>
            </li>
          );
        })}
      </ol>
      {trvani ? <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Celkem <span className="num">{trvani}</span></p> : null}
    </>
  );
}

function Strach({ v, konec }: { v: PohledVysetreni; konec: boolean }) {
  const zmena = zmenaStrachu(v.pred, v.po);
  const hodnota = (h: number | null, popis: string) => (
    <div className="strach-hodnota">
      <b>{jeStrach(h) ? h : '–'}</b>
      <span className="strach-tecky" data-ton={jeStrach(h) ? strachTon(h) : undefined} aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => <i key={i} className={jeStrach(h) && i <= h ? 'plna' : ''} />)}
      </span>
      <span>{popis}</span>
    </div>
  );
  return (
    <section className="karta" aria-labelledby="h-strach">
      <h2 id="h-strach">Strach <small>dítě ukáže na prstech 0 až 5</small></h2>
      <div className="strach">
        {hodnota(v.pred, 'před')}
        <p className="strach-sipka">
          {zmena ? (
            <>
              <b>{zmena.smer === 'dolu' ? `o ${zmena.body} ${bodu(zmena.body)} méně` : zmena.smer === 'nahoru' ? `o ${zmena.body} ${bodu(zmena.body)} víc` : 'beze změny'}</b>
              {zmena.procenta != null && zmena.smer === 'dolu' ? `${zmena.procenta} %` : ''}
            </>
          ) : jeStrach(v.pred) ? (
            konec ? 'Hugo se zeptá po vyšetření' : 'po vyšetření'
          ) : (
            'Hugo se zeptá na začátku'
          )}
        </p>
        {hodnota(v.po, 'po')}
      </div>
    </section>
  );
}

function Predani({ v }: { v: PohledVysetreni }) {
  const { souhrn } = v;
  const oznam = useOznam();
  const [ceka, setCeka] = useState<string | null>(null);
  const radky = souhrn ? radkySouhrnu(souhrn.text) : [];
  const pise = ceka != null && ceka === (souhrn?.cas ?? '');
  useEffect(() => {
    if (!pise) return;
    const t = window.setTimeout(() => setCeka(null), 20_000);
    return () => window.clearTimeout(t);
  }, [pise]);

  async function aktualizovat() {
    setCeka(souhrn?.cas ?? '');
    try {
      const r = await api.souhrn(v.device.id, v.navsteva?.id ?? null);
      if (!r.ok) { setCeka(null); oznam({ ton: 'danger', text: r.zprava || 'Medvídek souhrn nepřijal.' }); }
    } catch (e) {
      setCeka(null);
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Souhrn se nepodařilo vyžádat.' });
    }
  }
  async function kopirovat() {
    try {
      await navigator.clipboard.writeText(radky.join('\n'));
      oznam({ ton: 'ok', text: 'Předání je ve schránce.' });
    } catch {
      oznam({ ton: 'danger', text: 'Kopírování se nepovedlo. Text podržte a zkopírujte ručně.' });
    }
  }
  return (
    <section className="karta predani" aria-labelledby="h-predani">
      <h2 id="h-predani">
        Předání
        {souhrn ? <small>{souhrn.aktualizovano ? 'aktualizováno' : 'souhrn z'} {casSekundy(souhrn.cas).slice(0, 5)}</small> : null}
      </h2>
      {radky.length > 0 ? <div>{radky.map((r, i) => <p key={i}>{r}</p>)}</div> : <p className="muted">Medvídek pošle tři řádky pro další sestru po vyšetření. Můžete si o ně říct i dřív.</p>}
      {pise ? <p role="status" className="muted">Medvídek píše nový souhrn…</p> : null}
      <div className="radky-akci">
        <Tlacitko male disabled={radky.length === 0} ikona={<Copy aria-hidden size={18} />} onClick={() => void kopirovat()}>Kopírovat</Tlacitko>
        <Tlacitko male nacita={pise} disabled={!v.dostupny} ikona={<RefreshCw aria-hidden size={18} />} onClick={() => void aktualizovat()}>{radky.length ? 'Napsat znovu' : 'Vyžádat souhrn'}</Tlacitko>
      </div>
      {radky.length > 0 ? <p className="muted" style={{ fontSize: 'var(--t-xs)' }}>Píše medvídek z rozhovoru s dítětem a může se mýlit. Důležité si ověřte.</p> : null}
    </section>
  );
}

function JazykAZprava({ v }: { v: PohledVysetreni }) {
  const oznam = useOznam();
  const idZ = useId();
  const [text, setText] = useState('');
  const [hlas, setHlas] = useState<'sestra' | 'hugo'>('sestra');
  const [busy, setBusy] = useState(false);
  const [menim, setMenim] = useState(false);
  const id = v.device.id;

  async function zmenitJazyk(j: Jazyk) {
    if (j === v.jazyk) return;
    setMenim(true);
    try {
      await api.jazyk(id, j, v.navsteva?.id ?? null);
      oznam({ ton: 'ok', text: v.dostupny ? `Jazyk dítěte: ${JAZYK_POPIS[j]}.` : 'Jazyk je uložený. Medvídek ho dostane po připojení.' });
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Jazyk se nepodařilo změnit.' });
    } finally {
      setMenim(false);
    }
  }

  async function poslat() {
    if (!text.trim() || busy || !v.dostupny) return;
    setBusy(true);
    try {
      const r = await api.rict(id, text.trim(), hlas, v.navsteva?.id ?? null);
      if (!r.ok) {
        oznam({ ton: 'danger', text: r.zprava || 'Medvídek zprávu nepřijal.' });
        return;
      }
      setText('');
      oznam({ ton: 'ok', text: r.odlozeno ? 'Zpráva se pošle, až se medvídek připojí.' : 'Medvídek zprávu řekne dítěti.' });
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Zprávu se nepodařilo poslat.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="karta" aria-labelledby="h-zprava">
      <h2 id="h-zprava">Zpráva pro dítě</h2>
      <div className="pole">
        <label htmlFor={idZ} className="sr">Text zprávy</label>
        <textarea id={idZ} className="vstup" rows={3} maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Co má Hugo dítěti říct?" />
        <small>Napište česky, medvídek to dítěti řekne nahlas{v.jazyk !== 'cs' && v.jazyk !== 'auto' ? ` ${JAZYK_DO[v.jazyk]}` : ''}.</small>
      </div>
      <Volby nazev="Jak to řekne" hodnota={hlas} moznosti={[{ value: 'sestra', label: 'Vzkaz od sestřičky' }, { value: 'hugo', label: 'Po svém' }]} onZmena={setHlas} />
      <Tlacitko varianta="primarni" nacita={busy} disabled={!text.trim() || !v.dostupny} ikona={<Send aria-hidden size={18} />} onClick={() => void poslat()}>
        Poslat medvídkovi
      </Tlacitko>
      {!v.dostupny ? <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Zprávu můžete poslat, až bude medvídek připravený.</p> : null}
      <Volby nazev="Jazyk dítěte" hodnota={v.jazyk} moznosti={JAZYKY.map((j) => ({ value: j, label: j === 'auto' ? 'Poznat sám' : JAZYK_POPIS[j] }))} onZmena={(j) => void zmenitJazyk(j)} zakazano={menim || !!v.spojeni?.nepotvrzeno} />
    </section>
  );
}

/* ------------------------------------------------------------------ ovládání medvídka */

function Ovladani({ p, pripojeno }: { p: PohledZarizeni; pripojeno: boolean }) {
  const oznam = useOznam();
  const [hledam, setHledam] = useState(false);
  const [odeslana, setOdeslana] = useState<{ cil: number; puvodni: number } | null>(null);
  const hlasena = p.spojeni?.hlasitost ?? p.device.DEFAULT_VOLUME;
  const hodnota = odeslana && odeslana.puvodni === hlasena ? odeslana.cil : hlasena;
  const muze = pripojeno && dostupny(p);

  async function najit() {
    setHledam(true);
    try {
      const v = vyhodnotit(await api.prikaz(p.device.id, { prikaz: 'najit' }, p.navstevaId ?? null), 'Medvídek 8 sekund bliká a pípá.');
      oznam({ ton: v.tone, text: v.text });
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Medvídka se nepodařilo vyhledat.' });
    } finally {
      setHledam(false);
    }
  }
  async function hlasitost(delta: number) {
    const cil = omezitHlasitost(hodnota + delta);
    if (cil === hodnota) return;
    setOdeslana({ cil, puvodni: hlasena });
    try {
      const v = vyhodnotit(await api.prikaz(p.device.id, { prikaz: 'hlasitost', hodnota: cil }, p.navstevaId ?? null), '');
      if (v.tone !== 'ok') oznam({ ton: v.tone, text: v.text });
      if (!v.hotovo) setOdeslana(null);
    } catch (e) {
      setOdeslana(null);
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Hlasitost se nepodařilo změnit.' });
    }
  }
  return (
    <section className="karta" aria-labelledby="h-ovladani">
      <h2 id="h-ovladani">Medvídek {p.device.nazev}</h2>
      <div className="hlasitost" role="group" aria-label="Hlasitost">
        <span className="muted">Hlasitost</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          <Tlacitko aria-label="Ztišit" disabled={!muze || hodnota <= 0} onClick={() => void hlasitost(-KROK_HLASITOSTI)} ikona={<Minus aria-hidden />} />
          <output aria-live="polite" className="num">{muze ? `${hodnota} %` : '–'}</output>
          <Tlacitko aria-label="Zesílit" disabled={!muze || hodnota >= 100} onClick={() => void hlasitost(KROK_HLASITOSTI)} ikona={<Plus aria-hidden />} />
        </span>
      </div>
      <Tlacitko disabled={!muze} nacita={hledam} ikona={<LocateFixed aria-hidden />} onClick={() => void najit()}>Najít: zabliká a pípne</Tlacitko>
    </section>
  );
}

function VratitList({ p, navsteva, pripojeno, onZavrit }: {
  p: PohledZarizeni;
  navsteva: string | null;
  pripojeno: boolean;
  onZavrit: () => void;
}) {
  const oznam = useOznam();
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState('');
  async function vratit() {
    if (busy || !pripojeno) return;
    setBusy(true);
    setChyba('');
    try {
      // I původní stav bez návštěvy musí server porovnat s aktuálním přiřazením.
      const v = vyhodnotit(await api.vratit(p.device.id, navsteva), 'Pacient je odepnutý. Medvídka nyní očistěte.');
      if (!v.hotovo) {
        setChyba(v.text);
        return;
      }
      oznam({ ton: v.tone, text: v.text });
      onZavrit();
    } catch (e) {
      if (e instanceof ApiChyba && e.status === 409) {
        oznam({ ton: 'danger', text: 'Návštěva se změnila. Zkontrolujte medvídka na oddělení.' });
        onZavrit();
      } else {
        setChyba(e instanceof ApiChyba ? e.message : 'Pacienta se nepodařilo odepnout.');
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <List
      otevreno
      onZavrit={() => { if (!busy) onZavrit(); }}
      nadpis={`Odepnout pacienta od medvídka ${p.device.nazev}?`}
      popis="Smaže se jméno a věk dítěte, paměť medvídka, přepisy a souhrn. Nejde to vzít zpět."
      pata={
        <>
          <Tlacitko onClick={onZavrit} disabled={busy}>Nechat u dítěte</Tlacitko>
          <Tlacitko varianta="nebezpecne plne" nacita={busy} disabled={!pripojeno} onClick={() => void vratit()}>Odepnout a smazat</Tlacitko>
        </>
      }
    >
      <p>Dítě: <b>{diteText(p.device)}</b></p>
      <p>Po odepnutí pacienta medvídka očistěte.</p>
      {!dostupny(p) ? <p className="muted">Medvídek není připojený. Údaje smaže, až se připojí.</p> : null}
      {!pripojeno ? <p className="pruh spojeni" role="status">Čekám na spojení s Centrem.</p> : null}
      {chyba ? <p className="pruh spojeni" role="alert">{chyba}</p> : null}
    </List>
  );
}

/* ------------------------------------------------------------------ obrazovka */

export default function MedvidekScreen() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { snapshot, spojeni, pripojeno, medvidci } = useMedvidci();
  const p = medvidci.find((p) => p.device.id === id);
  const v = p && snapshot ? slozitVysetreni(snapshot, id) : null;

  const zpet = () => (window.history.length > 1 ? navigate(-1) : navigate('/', { replace: true }));
  const hlava = (
    <header className="top">
      <button type="button" className="back" onClick={zpet} aria-label="Zpět na oddělení">
        <ArrowLeft aria-hidden />
      </button>
      <span className="top-title">{p?.device.nazev ?? 'Medvídek'}</span>
      <span className="live" data-stav={spojeni} role="status"><i aria-hidden />{spojeni === 'pripojeno' ? 'Živě' : spojeni === 'pripojuji' ? 'Připojuji' : 'Bez spojení'}</span>
    </header>
  );

  if (!snapshot) return <>{hlava}<main className="screen bez-tabu"><p className="muted" role="status">Načítám…</p></main></>;
  if (!p || !v) {
    return (
      <>
        {hlava}
        <main className="screen bez-tabu">
          <div className="prazdno">
            <h3>Medvídek tu není</h3>
            <p>Medvídek může být zapůjčený domů, přesunutý nebo odebraný.</p>
            <Link className="btn" to="/">Zpět na oddělení</Link>
          </div>
        </main>
      </>
    );
  }

  // Při změně návštěvy ihned zahodit potvrzení, rozepsanou zprávu i rozpracovaný krok.
  // U starších záznamů bez návštěvy se může změnit jen jméno či věk u stejného medvídka.
  const klic = JSON.stringify([id, p.device.oddeleni, p.vydan, v.navsteva?.id, p.device.CHILD_NAME, p.device.CHILD_AGE]);
  return <>{hlava}<DetailMedvidka key={klic} p={p} v={pripojeno ? v : { ...v, dostupny: false }} pripojeno={pripojeno} /></>;
}

function DetailMedvidka({ p, v, pripojeno }: { p: PohledZarizeni; v: PohledVysetreni; pripojeno: boolean }) {
  const id = p.device.id;
  const faze = v.faze;
  const { odesilam, chyba, poslat } = useKroky(id, faze, v.navsteva?.id ?? null);
  const [zahajeno, setZahajeno] = useState(false);
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState<{ navsteva: string | null } | null>(null);
  const bezi = p.vydan && (faze != null || odesilam != null || zahajeno);
  const konec = faze != null && faze === v.kroky[v.kroky.length - 1];
  const dalsi = dalsiKrok(v.kroky, odesilam ?? faze);

  // Během vyšetření displej nezhasne (sestra má ruce plné a telefon položený).
  const drzet = bezi && !konec;
  useEffect(() => {
    nativni.drzetDisplej(drzet);
    return () => nativni.drzetDisplej(false);
  }, [drzet]);

  const zakazano = !v.dostupny || !pripojeno;
  const lzeVydat = pripojeno && volny(p);
  const vychoziDech = bezi && v.dychani;

  return (
    <>
      <main className="screen bez-tabu" id="obsah" data-hugo-vysetreni={bezi ? '' : undefined}>
        <Hlava p={p} v={v} dychani={vychoziDech} pripojeno={pripojeno} />

        {vychoziDech ? <Dychani /> : null}

        {!p.vydan ? (
          <div className="prazdno" role="status">
            <h3>{lzeVydat ? 'Medvídek je volný' : duvodNedostupnosti(p, pripojeno)}</h3>
            {lzeVydat ? <p>Vydejte ho dítěti. Pak tady povedete vyšetření krok za krokem.</p> : null}
            {pripojeno && p.stav === 'offline' ? <p>Zapněte medvídka ve Wi-Fi oddělení.</p> : null}
          </div>
        ) : (
          <>
            {bezi && !konec ? <HugoRika v={v} cinnost={popisCinnosti(p.spojeni?.stav)} /> : null}
            {v.navsteva ? <Priprava navsteva={v.navsteva} /> : null}
            {v.souhrn ? <Predani v={v} /> : null}

            {v.kroky.length > 0 ? (
              <section className="karta" aria-labelledby="h-vysetreni">
                <h2 id="h-vysetreni">
                  {v.vysetreniText}
                  <small>{konec ? 'hotovo' : bezi ? 'probíhá' : 'nezačalo'}</small>
                </h2>
                {bezi ? (
                  <Kroky v={v} odesilam={odesilam} />
                ) : (
                  <p className="muted">Po zahájení povede Hugo dítě krok za krokem: {v.kroky.map((k) => KROK_POPIS[k]).join(', ')}. Další krok pošlete tlačítkem dole nebo tlačítkem na medvídkovi.</p>
                )}
                {zakazano ? <p className="pruh spojeni" role="status">{pripojeno ? `${duvodNedostupnosti(p, true)}.` : 'Čekám na spojení s Centrem.'} Další krok teď nelze odeslat.</p> : null}
                {chyba ? <p className="pruh spojeni" role="alert">{chyba}</p> : null}
              </section>
            ) : null}

            <Strach v={v} konec={konec} />
            {v.souhrn ? null : <Predani v={v} />}

            <Link className="odkaz-radek" to={`/medvidek/${encodeURIComponent(id)}/prepis`}>
              <div>
                Přepis rozhovoru
                <small>Citlivé údaje. Každé otevření se zapíše do záznamu činností.</small>
              </div>
              <ChevronRight className="chevron" aria-hidden />
            </Link>

            <JazykAZprava v={v} />
          </>
        )}

        <Ovladani p={p} pripojeno={pripojeno} />

        {p.vydan ? (
          <Tlacitko varianta="nebezpecne" cele disabled={!pripojeno} ikona={<RotateCcw aria-hidden />} onClick={() => setVratit({ navsteva: v.navsteva?.id ?? null })}>Odepnout pacienta a smazat údaje</Tlacitko>
        ) : null}
      </main>

      {(p.vydan ? v.kroky.length > 0 : lzeVydat) ? <div className="dole">
        {!p.vydan ? (
          <Tlacitko varianta="primarni" velke ikona={<UserPlus aria-hidden />} onClick={() => setVydat(true)}>Vydat dítěti</Tlacitko>
        ) : !bezi ? (
          <Tlacitko
            varianta="primarni"
            velke
            disabled={zakazano}
            ikona={<Play aria-hidden />}
            onClick={() => {
              setZahajeno(true);
              void poslat(v.kroky[0]);
            }}
          >
            Zahájit vyšetření
          </Tlacitko>
        ) : dalsi ? (
          <Tlacitko varianta="primarni" velke disabled={zakazano || odesilam != null} ikona={<SkipForward aria-hidden />} onClick={() => { nativni.hmat('potvrzeni'); void poslat(dalsi); }}>
            {dalsi === v.kroky[v.kroky.length - 1] ? 'Hotovo' : `Další: ${KROK_POPIS[dalsi]}`}
          </Tlacitko>
        ) : (
          <p className="muted" style={{ textAlign: 'center', padding: '0.75rem 0' }}>
            Vyšetření je hotové.{jeStrach(v.po) ? '' : ' Hugo se dítěte zeptá, jak se cítí.'}
          </p>
        )}
      </div> : null}

      <VydatList otevreno={vydat} zarizeniId={id} oddeleni={p.device.oddeleni} onZavrit={() => setVydat(false)} />
      {vratit ? <VratitList p={p} navsteva={vratit.navsteva} pripojeno={pripojeno} onZavrit={() => setVratit(null)} /> : null}
    </>
  );
}
