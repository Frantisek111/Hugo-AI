/**
 * Jeden medvídek: u koho je, vyšetření krok za krokem, strach před a po, předání, zpráva dítěti a ovládání.
 * Hlavní akce (zahájit, další krok, vydat) je vždy dole pod palcem. Během vyšetření displej nezhasne.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Copy, LocateFixed, Minus, Play, Plus, RefreshCw, RotateCcw, Send, SkipForward, UserPlus } from 'lucide-react';
import { JAZYKY, JAZYK_DO, JAZYK_POPIS, type Jazyk } from '@shared/protokol';
import { api, ApiChyba } from '@client/api';
import { usePredani, type PredaniMedvidka } from '@client/hooks/usePredani';
import { videnoText, type PohledZarizeni } from '@client/lib/zarizeni';
import { duvodNedostupnosti, mluvi, useMedvidci, volny } from '../lib/medvidci';
import { KROK_HLASITOSTI, omezitHlasitost, vyhodnotit } from '@client/screens/Zarizeni/model';
import { bodu, casSekundy, dalsiKrok, jeStrach, KROK_POPIS, popisCinnosti, stavKroku, strachTon, trvaniOsy, zmenaStrachu, casKroku } from '@client/vysetreni/model';
import { useKroky } from '@client/vysetreni/useKroky';
import { slozitVysetreni, type PohledVysetreni } from '@client/vysetreni/useVysetreni';
import { radkySouhrnu } from './predani';
import { nativni } from '../lib/native';
import { useTed } from '../lib/stav';
import { Kruh, List, StavPredani, Tlacitko, Volby, useOznam } from '../ui/prvky';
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

function JazykAZprava({ v, pripojeno }: { v: PohledVysetreni; pripojeno: boolean }) {
  const oznam = useOznam();
  const idZ = useId();
  const [text, setText] = useState('');
  const [hlas, setHlas] = useState<'sestra' | 'hugo'>('sestra');
  const [busy, setBusy] = useState(false);
  const [menim, setMenim] = useState(false);
  const id = v.device.id;
  const lzeJazyk = pripojeno && !v.spojeni?.nepotvrzeno && !menim && !busy;
  const uprava = useRef(0);

  async function zmenitJazyk(j: Jazyk) {
    if (!lzeJazyk || j === v.jazyk) return;
    setMenim(true);
    try {
      await api.jazyk(id, j, v.navsteva?.id ?? null);
      oznam({ ton: 'ok', text: `Centrum uložilo jazyk dítěte: ${JAZYK_POPIS[j]}.` });
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Jazyk se nepodařilo změnit.' });
    } finally {
      setMenim(false);
    }
  }

  async function poslat() {
    if (!text.trim() || busy || menim || !v.dostupny) return;
    const odeslanaUprava = uprava.current;
    setBusy(true);
    try {
      const r = await api.rict(id, text.trim(), hlas, v.navsteva?.id ?? null);
      if (!r.ok) {
        oznam({ ton: 'danger', text: r.zprava || 'Medvídek zprávu nepřijal.' });
        return;
      }
      if (uprava.current === odeslanaUprava) setText('');
      oznam({ ton: 'ok', text: 'Medvídek potvrdil přijetí zprávy.' });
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
        <textarea id={idZ} className="vstup" rows={3} maxLength={500} value={text} onChange={(e) => { uprava.current++; setText(e.target.value); }} placeholder="Co má Hugo dítěti říct?" />
        <small>Napište česky, medvídek to dítěti řekne nahlas{v.jazyk !== 'cs' && v.jazyk !== 'auto' ? ` ${JAZYK_DO[v.jazyk]}` : ''}.</small>
      </div>
      <Volby nazev="Jak to řekne" hodnota={hlas} moznosti={[{ value: 'sestra', label: 'Vzkaz od sestřičky' }, { value: 'hugo', label: 'Po svém' }]} onZmena={setHlas} />
      <Tlacitko varianta="primarni" nacita={busy} disabled={!text.trim() || !v.dostupny || menim} ikona={<Send aria-hidden size={18} />} onClick={() => void poslat()}>
        Poslat medvídkovi
      </Tlacitko>
      {!v.dostupny ? <p className="muted" style={{ fontSize: 'var(--t-s)' }}>Zprávu můžete poslat, až bude medvídek připravený.</p> : null}
      <Volby nazev="Jazyk dítěte" hodnota={v.jazyk} moznosti={JAZYKY.map((j) => ({ value: j, label: j === 'auto' ? 'Poznat sám' : JAZYK_POPIS[j] }))} onZmena={(j) => void zmenitJazyk(j)} zakazano={!lzeJazyk} />
    </section>
  );
}

/* ------------------------------------------------------------------ ovládání medvídka */

function Ovladani({ p, pripojeno }: { p: PohledZarizeni; pripojeno: boolean }) {
  const oznam = useOznam();
  const [hledam, setHledam] = useState(false);
  const [nastavuji, setNastavuji] = useState<number | null>(null);
  const hodnota = p.spojeni?.hlasitost ?? p.device.DEFAULT_VOLUME;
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
    if (!muze || nastavuji !== null || cil === hodnota) return;
    setNastavuji(cil);
    try {
      const v = vyhodnotit(await api.prikaz(p.device.id, { prikaz: 'hlasitost', hodnota: cil }, p.navstevaId ?? null), '');
      if (v.tone !== 'ok') oznam({ ton: v.tone, text: v.text });
    } catch (e) {
      oznam({ ton: 'danger', text: e instanceof ApiChyba ? e.message : 'Hlasitost se nepodařilo změnit.' });
    } finally {
      setNastavuji(null);
    }
  }
  return (
    <section className="karta" aria-labelledby="h-ovladani">
      <h2 id="h-ovladani">Medvídek {p.device.nazev}</h2>
      <div className="hlasitost" style={{ flexWrap: 'wrap' }} role="group" aria-label="Hlasitost">
        <span className="muted">{p.spojeni?.hlasitost == null ? 'Výchozí hlasitost' : 'Hlasitost'}</span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
          <Tlacitko aria-label="Ztišit" disabled={!muze || nastavuji !== null || hodnota <= 0} onClick={() => void hlasitost(-KROK_HLASITOSTI)} ikona={<Minus aria-hidden />} />
          <output aria-live="polite" className="num">{muze ? `${hodnota} %` : '–'}</output>
          <Tlacitko aria-label="Zesílit" disabled={!muze || nastavuji !== null || hodnota >= 100} onClick={() => void hlasitost(KROK_HLASITOSTI)} ikona={<Plus aria-hidden />} />
        </span>
      </div>
      {nastavuji !== null && <p className="muted" role="status">Nastavuji hlasitost na {nastavuji} %…</p>}
      <Tlacitko disabled={!muze} nacita={hledam} ikona={<LocateFixed aria-hidden />} onClick={() => void najit()}>Najít: zabliká a pípne</Tlacitko>
    </section>
  );
}

type KontrolaVraceni = { navsteva: string | null; revize: string; nazev: string; umisteni: string };

function VratitList({ p, kontrola, pripojeno, predat, busy, setBusy, onZavrit }: {
  p: PohledZarizeni;
  kontrola: KontrolaVraceni;
  pripojeno: boolean;
  predat: PredaniMedvidka['predat'];
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onZavrit: () => void;
}) {
  const oznam = useOznam();
  const popis = useId();
  const nechat = useId();
  // List nejprve uloží fokus pro návrat. Enter po otevření smí pouze zrušit vrácení.
  useEffect(() => { document.getElementById(nechat)?.focus({ preventScroll: true }); }, [nechat]);
  const odesilam = useRef(false);
  const [chyba, setChyba] = useState('');
  const ceka = p.spojeni?.nepotvrzeno;
  // Vrácení může nahradit čekající vydání či smazání, nikoli aktualizaci nebo odpárování.
  const lzeVratit = pripojeno && !chyba && (!ceka || ceka === 'vydat' || ceka === 'vratit');
  async function vratit() {
    if (odesilam.current || busy || !lzeVratit) return;
    odesilam.current = true;
    setBusy(true);
    setChyba('');
    try {
      // I původní stav bez návštěvy musí server porovnat s aktuálním přiřazením.
      await predat(p.device, { vratit: kontrola.navsteva, revize: kontrola.revize });
      onZavrit();
    } catch (e) {
      if (e instanceof ApiChyba && e.status === 409) {
        oznam({ ton: 'danger', text: e.message });
        onZavrit();
      } else {
        setChyba(e instanceof ApiChyba ? e.message : 'Vrácení není potvrzené. Zkontrolujte stav medvídka.');
      }
    } finally {
      odesilam.current = false;
      setBusy(false);
    }
  }
  return (
    <List
      otevreno
      onZavrit={() => { if (!busy) onZavrit(); }}
      nadpis={`Vrátit medvídka „${kontrola.nazev}“?`}
      pata={
        <div style={{ display: 'grid', gap: '0.5rem', minWidth: 0 }}>
          {chyba ? <p className="pruh spojeni" role="alert">{chyba}</p>
            : !pripojeno ? <p className="pruh spojeni" role="status">Čekám na spojení s Centrem.</p>
            : busy ? <p role="status">Čekáme na potvrzení smazání.</p>
            : !dostupny(p) ? <p className="muted" role="status">{duvodNedostupnosti(p, true)}.</p> : null}
          <Tlacitko id={nechat} onClick={onZavrit} disabled={busy}>{chyba ? 'Zavřít' : 'Nechat u dítěte'}</Tlacitko>
          <Tlacitko varianta="nebezpecne plne" aria-describedby={popis} nacita={busy} disabled={!lzeVratit} onClick={() => void vratit()}>
            Vrátit a smazat údaje
          </Tlacitko>
        </div>
      }
    >
      <div id={popis} style={{ display: 'grid', gap: '0.75rem' }}>
        <dl style={{ display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr)', gap: '0.25rem 0.75rem' }}>
          <dt className="muted">Dítě</dt><dd><strong>{diteText(p.device)}</strong></dd>
          <dt className="muted">Oddělení</dt><dd>{p.device.oddeleni || '—'}</dd>
          {kontrola.umisteni?.trim() ? <><dt className="muted">Umístění</dt><dd>{kontrola.umisteni}</dd></> : null}
          <dt className="muted">ID medvídka</dt><dd>{p.device.id}</dd>
        </dl>
        <div style={{ display: 'grid', gap: '0.5rem', fontSize: 'var(--t-s)' }}>
          <p><strong>Vrácení nejde vzít zpět.</strong>{' '}{kontrola.navsteva
            ? 'Návštěva se uzavře a rodiče k ní ztratí přístup. Záznam o návštěvě zůstane po nastavenou dobu uchování.'
            : 'Medvídek nemá aktivní návštěvu.'}</p>
          <p>Centrum smaže přepisy rozhovorů a souhrn dne. Medvídkovi pošle pokyn ke smazání paměti.</p>
          <p>Počkejte, až medvídek potvrdí smazání. Pak ho očistěte, než ho předáte dalšímu dítěti.</p>
        </div>
      </div>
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
  const predani = usePredani(p ? [p] : []);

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

  if (predani.blokovane.has(id) && (p.vydan || !p.spojeni?.nepotvrzeno)) {
    return (
      <>
        {hlava}
        <main className="screen bez-tabu" id="obsah">
          <StavPredani predani={predani} />
          <p className="muted">Zkontrolujte aktuální stav medvídka v přehledu oddělení.</p>
          <Link className="btn" to="/">Zpět na oddělení</Link>
        </main>
      </>
    );
  }

  // Při změně návštěvy ihned zahodit potvrzení, rozepsanou zprávu i rozpracovaný krok.
  // U starších záznamů bez návštěvy se může změnit jen jméno či věk u stejného medvídka.
  const klic = JSON.stringify([id, p.device.mac, p.device.oddeleni, p.vydan, v.navsteva?.id, p.device.CHILD_NAME, p.device.CHILD_AGE]);
  return <>{hlava}<DetailMedvidka key={klic} p={p} v={pripojeno ? v : { ...v, dostupny: false }} pripojeno={pripojeno} predani={predani} /></>;
}

function DetailMedvidka({ p, v, pripojeno, predani }: { p: PohledZarizeni; v: PohledVysetreni; pripojeno: boolean; predani: PredaniMedvidka }) {
  const id = p.device.id;
  const faze = v.faze;
  const { odesilam, chyba, poslat } = useKroky(id, faze, v.navsteva?.id ?? null);
  const [vydat, setVydat] = useState(false);
  const [vratit, setVratit] = useState<KontrolaVraceni | null>(null);
  const [vracim, setVracim] = useState(false);
  const { nazev, umisteni } = p.device;
  const revize = p.revizeVraceni;
  const navsteva = v.navsteva?.id ?? null;
  // Změna pokoje nebo revize zavře jen potvrzení. Rozpracovaná zpráva patří dál téže návštěvě.
  const platne = vratit && vratit.revize === revize && vratit.navsteva === navsteva
    && vratit.nazev === nazev && vratit.umisteni === umisteni;
  useEffect(() => {
    if (vratit && !platne) setVratit(null);
  }, [vratit, platne]);
  const bezi = p.vydan && faze != null;
  const konec = faze != null && faze === v.kroky[v.kroky.length - 1];
  const dalsi = dalsiKrok(v.kroky, faze);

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
        <StavPredani predani={predani} />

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
                {bezi || odesilam ? (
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

            <JazykAZprava v={v} pripojeno={pripojeno} />
          </>
        )}

        <Ovladani p={p} pripojeno={pripojeno} />

        {p.vydan ? (
          <div>
            <Tlacitko varianta="nebezpecne" cele disabled={!pripojeno || !revize || vracim} ikona={<RotateCcw aria-hidden />}
              onClick={() => { if (revize) setVratit({ navsteva, revize, nazev, umisteni }); }}>
              Vrátit medvídka
            </Tlacitko>
            {pripojeno && !revize ? <p className="muted" role="status">Chybí údaje pro vrácení. Obnovte přehled a zkontrolujte medvídka.</p> : null}
          </div>
        ) : null}
      </main>

      {(p.vydan ? v.kroky.length > 0 : lzeVydat) ? <div className="dole">
        {!p.vydan ? (
          <Tlacitko varianta="primarni" velke ikona={<UserPlus aria-hidden />} onClick={() => setVydat(true)}>Vydat dítěti</Tlacitko>
        ) : odesilam ? (
          <p role="status" className="muted">Čekám na potvrzení kroku „{KROK_POPIS[odesilam]}“.</p>
        ) : !bezi ? (
          <Tlacitko
            varianta="primarni"
            velke
            disabled={zakazano}
            ikona={<Play aria-hidden />}
            onClick={() => void poslat(v.kroky[0])}
          >
            Zahájit vyšetření
          </Tlacitko>
        ) : dalsi ? (
          <Tlacitko varianta="primarni" velke disabled={zakazano} ikona={<SkipForward aria-hidden />} onClick={() => void poslat(dalsi)}>
            {dalsi === v.kroky[v.kroky.length - 1] ? 'Hotovo' : `Další: ${KROK_POPIS[dalsi]}`}
          </Tlacitko>
        ) : konec ? (
          <p className="muted" style={{ textAlign: 'center', padding: '0.75rem 0' }}>
            Vyšetření je hotové.{jeStrach(v.po) ? '' : ' Čekáme na odpověď dítěte.'}
          </p>
        ) : null}
      </div> : null}

      <VydatList otevreno={vydat} predani={predani} zarizeniId={id} oddeleni={p.device.oddeleni} onZavrit={() => setVydat(false)} />
      {vratit && platne ? (
        <VratitList p={p} predat={predani.predat} kontrola={vratit} pripojeno={pripojeno}
          busy={vracim} setBusy={setVracim} onZavrit={() => setVratit(null)} />
      ) : null}
    </>
  );
}
