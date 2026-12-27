/**
 * Přivolání sestry přes celou obrazovku. Zůstane, dokud na každé přivolání někdo neklepne „Jdu tam“.
 * Tlačítko je dole pod palcem a první 0,8 s se „nabíjí“: přivolání se objeví samo a nesmí nikoho poslat omylem.
 * Na zamčené obrazovce se „Jdu tam“ potvrdí PINem, ať je vidět, kdo jde. Údaje o dítěti se pak neukazují.
 */
import { useEffect, useRef, useState } from 'react';
import { BellRing, Check, DoorOpen, Hand, HandHelping, VolumeX } from 'lucide-react';
import { UROVEN_POPIS, type Upozorneni } from '@shared/udalosti';
import { DLOUHE_HESLO, prilisDlouheHeslo } from '@shared/ucty';
import type { Device } from '@shared/schema';
import { ikonaKomponenta, textUpozorneni } from '@client/alerts/text';
import { useReakce } from '@client/alerts/reakce';
import { jakDlouho, mimoNavstevu, popisMedvidka } from '@client/alerts/privolani';
import { BEZ_ZVUKU, zapnoutZvuk } from '@client/alerts/zvuk';
import { BEZ_SPOJENI, useLive, vypadek } from '@client/hooks/useLive';
import { usePriSkryti } from '@client/ucty/heslo';
import { textChyby, ucet, useUcet } from '@client/ucty/ucet';
import { nativni } from '../lib/native';
import { hhmm, let_, useTed, useZpet } from '../lib/stav';
import { useUpozorneni } from '../lib/upozorneni';
import { Kruh, List, PinKlavesnice, Tlacitko } from '../ui/prvky';
import { useChybaPole } from './Brana';

const POJISTKA_MS = 800;

const nazevMedvidka = (n: string) => n.trim().replace(/^medv[ií]dek\s+/i, '');

function dite(d: Pick<Device, 'CHILD_NAME' | 'CHILD_AGE'> | null | undefined): string {
  if (!d) return '';
  const j = d.CHILD_NAME?.trim();
  const v = d.CHILD_AGE?.trim();
  return [j, v ? let_(v) : ''].filter(Boolean).join(', ');
}

export function Volani() {
  const { privolani, zvuk, jduTam } = useUpozorneni();
  const zive = useLive();
  const { snapshot } = zive;
  const { zamceno, uzivatel } = useUcet();
  const ted = useTed();
  const [vybrane, setVybrane] = useState<string | null>(null);
  const [overuji, setOveruji] = useState(false);
  const [heslem, setHeslem] = useState(false);
  const [chyba, setChyba] = useState<string>();
  const [overujiUcet, setOverujiUcet] = useState(false);
  const zobrazeno = useRef(0);

  const u = privolani.find((p) => p.id === vybrane) ?? privolani[0];
  const reakce = useReakce(u?.id, 'jdu');
  const busy = overujiUcet || !!reakce?.ceka;
  const otevreno = Boolean(u);

  // pojistka se nabíjí znovu pro každé nově zobrazené přivolání
  useEffect(() => {
    zobrazeno.current = Date.now();
    setOveruji(false);
    setHeslem(false);
    setChyba(undefined);
  }, [u?.id, u?.predchozi]);

  // zpět nesmí přivolání zavřít: jen ukončí zadávání PINu
  useZpet(otevreno, () => { if (!busy) setOveruji(false); });

  useEffect(() => {
    if (!otevreno) return;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, [otevreno]);

  if (!u) return null;

  const zarizeni = zamceno || mimoNavstevu(u) ? null : snapshot?.zarizeni.find((d) => d.id === u.zarizeni);
  const naleh = u.uroven === 'nalehave' || u.eskalovano;
  const kratce = textUpozorneni(u);
  const IkonaUpozorneni = ikonaKomponenta(u);
  const maPodrobnosti = Boolean(
    (u.vzkaz?.trim() && u.vzkaz.trim() !== kratce)
    || (u.popis?.trim() && u.popis.trim() !== kratce)
    || u.citace?.trim(),
  );
  const eskalace = privolani.some((p) => p.eskalovano);
  const ostatni = privolani.filter((p) => p.id !== u.id);
  const jePin = uzivatel?.ma_pin && !heslem;
  const kdoDite = dite(zarizeni);
  const Potvrdit = mimoNavstevu(u) ? Hand : DoorOpen;

  async function jit() {
    if (!u || Date.now() - zobrazeno.current < POJISTKA_MS || busy) return;
    if (zamceno) {
      setOveruji(true);
      return;
    }
    await jduTam(u);
  }

  async function overitAJit(kod: string) {
    if (!u || busy) return;
    setOverujiUcet(true);
    setChyba(undefined);
    try {
      await ucet.odemknout(jePin ? { pin: kod } : { heslo: kod });
    } catch (e) {
      setChyba(textChyby(e, 'Přivolání se nepodařilo potvrdit. Zkuste to znovu.'));
      setOverujiUcet(false);
      return;
    }
    setOveruji(false);
    setOverujiUcet(false);
    await jduTam(u);
  }

  return (
    <div className="volani" role="alertdialog" aria-modal="true" aria-labelledby="volani-kdo" aria-describedby="volani-popis" data-nalehave={naleh ? '' : undefined} data-eskalace={eskalace ? '' : undefined}>
      <div className="volani-hlava">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem' }}>
          <BellRing aria-hidden size={20} />
          {UROVEN_POPIS[u.uroven]} {u.domov ? 'upozornění' : 'přivolání'}
        </span>
        <span>od {hhmm(u.cas)}</span>
      </div>

      <div className="volani-hlavni">
        <div className="volani-kdo">
          {!mimoNavstevu(u) && <Kruh nazev={nazevMedvidka(u.nazev_zarizeni)} stav="online" mluvi velky />}
          <div>
            <h1 id="volani-kdo" className={u.predchozi ? 'drive' : u.domov ? 'domov' : undefined}>
              {u.domov ? kratce : u.predchozi ? popisMedvidka(u) : nazevMedvidka(u.nazev_zarizeni)}
            </h1>
            {!u.predchozi && <p className="volani-misto">{u.domov ? popisMedvidka(u) : u.umisteni || 'Místnost neznámá'}</p>}
          </div>
        </div>
        {u.predchozi && !u.neurcene ? <p>Ověřte původní místo. Medvídek už může být jinde.</p> : null}
        {!mimoNavstevu(u) && <p className="volani-misto">{kdoDite ? `${kdoDite} volá sestru` : 'Volá sestru'}</p>}
        <p className="volani-cas" aria-hidden>čeká {jakDlouho(u.cas, ted)}</p>
        {u.domov ? (
          <p id="volani-popis" className="volani-popis">Po převzetí ostatní uvidí, kdo upozornění řeší.</p>
        ) : zamceno ? (
          <p id="volani-popis" className="volani-popis">Podrobnosti se zobrazí po odemknutí.</p>
        ) : (
          <>
            <p id="volani-popis" className="volani-popis" style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
              {IkonaUpozorneni ? <IkonaUpozorneni aria-hidden size={20} style={{ flexShrink: 0 }} /> : null}
              <span>{kratce}</span>
            </p>
            {maPodrobnosti ? (
              <details>
                <summary style={{ minHeight: '44px', display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600 }}>Podrobnosti</summary>
                {u.vzkaz?.trim() && u.vzkaz.trim() !== kratce ? <p>{u.vzkaz}</p> : null}
                {u.popis?.trim() && u.popis.trim() !== kratce ? <p>{u.popis}</p> : null}
                {u.citace?.trim() ? <blockquote>„{u.citace.trim()}“</blockquote> : null}
              </details>
            ) : null}
          </>
        )}
        {u.eskalovano ? <p style={{ fontWeight: 800 }}>{mimoNavstevu(u) ? 'Upozornění zatím nikdo nepřevzal. Vidí ho i správce a ostatní oddělení.' : 'Nikdo zatím nejde. Přivolání teď vidí i správce a ostatní oddělení.'}</p> : null}
        {vypadek(zive) && <p role="alert" style={{ fontWeight: 600 }}>Poslední známý stav. {BEZ_SPOJENI}</p>}
        {zvuk !== 'pripraven' ? (
          <p style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', fontWeight: 600 }}>
            <VolumeX aria-hidden size={20} />
            {zvuk === 'nepodporovano' ? BEZ_ZVUKU : 'Zvuk je pozastavený. Klepnutím na obrazovku ho zkuste zapnout.'}
          </p>
        ) : null}
      </div>

      {ostatni.length > 0 ? (
        <div className="volani-dalsi">
          <p style={{ fontWeight: 600 }}>Další upozornění</p>
          {ostatni.map((p) => (
            <button key={p.id} type="button" disabled={busy} onClick={() => { nativni.hmat('tap'); setVybrane(p.id); }}>
              <span>{p.predchozi ? popisMedvidka(p) : nazevMedvidka(p.nazev_zarizeni)}{p.predchozi ? null : p.domov ? ' – z domova' : p.umisteni ? `, ${p.umisteni}` : ''}</span>
              <span className="num">{jakDlouho(p.cas, ted)}</span>
            </button>
          ))}
        </div>
      ) : null}

      <div className="volani-akce">
        {reakce?.ceka === false && <p role="alert" style={{ fontWeight: 600 }}>{reakce.chyba}</p>}
        {overuji ? (
          jePin ? (
            <>
              <p style={{ fontWeight: 600, textAlign: 'center' }}>{mimoNavstevu(u) ? 'Potvrďte převzetí PINem' : 'Potvrďte PINem, že jdete'} ({uzivatel?.jmeno})</p>
              <PinKlavesnice onHotovo={(pin) => void overitAJit(pin)} chyba={chyba} zaneprazdneno={busy} />
              <Tlacitko male disabled={busy} onClick={() => { setChyba(undefined); setHeslem(true); }}>Použít heslo</Tlacitko>
            </>
          ) : (
            <HesloPotvrzeni prevzeti={mimoNavstevu(u)} jmeno={uzivatel?.jmeno ?? ''} chyba={chyba} busy={busy} onPotvrdit={(h) => void overitAJit(h)} />
          )
        ) : (
          <button key={u.id} type="button" className="jdu" onClick={() => void jit()} disabled={busy}>
            {busy ? <span className="tocitko" aria-hidden /> : <Potvrdit aria-hidden size={28} />}
            {mimoNavstevu(u) ? 'Přebírám' : 'Jdu tam'}
          </button>
        )}
      </div>
    </div>
  );
}

function HesloPotvrzeni({ prevzeti, jmeno, chyba, busy, onPotvrdit }: { prevzeti: boolean; jmeno: string; chyba?: string; busy: boolean; onPotvrdit: (h: string) => void }) {
  const [h, setH] = useState('');
  const kontrola = useChybaPole();
  const zprava = kontrola.pro('volani-heslo') ?? (h ? undefined : chyba);
  usePriSkryti(() => { setH(''); kontrola.zrusit(); });

  function potvrdit() {
    if (busy) return;
    if (!h) return kontrola.ohlasit('volani-heslo', 'Zadejte heslo.');
    if (prilisDlouheHeslo(h)) return kontrola.ohlasit('volani-heslo', DLOUHE_HESLO);
    kontrola.zrusit();
    setH('');
    onPotvrdit(h);
  }

  return (
    <form className="volani-pin" onSubmit={(e) => { e.preventDefault(); potvrdit(); }}>
      <label htmlFor="volani-heslo" style={{ fontWeight: 600 }}>Heslo: {jmeno}</label>
      <input id="volani-heslo" disabled={busy} className="vstup" type="password" value={h}
        aria-invalid={!!zprava} aria-describedby={zprava ? 'volani-chyba' : undefined}
        onChange={(e) => { setH(e.target.value); kontrola.zrusit(); }} autoComplete="current-password" autoFocus style={{ color: 'var(--ink)' }} />
      {zprava ? <p id="volani-chyba" role="alert" style={{ fontWeight: 600 }}>{zprava}</p> : null}
      <button type="submit" className="jdu" disabled={busy}>{prevzeti ? 'Potvrdit převzetí' : 'Potvrdit a jít'}</button>
    </form>
  );
}

/* ------------------------------------------------------------------ pruhy nahoře */

export function VyreseniList({ u, onZavrit }: { u: Upozorneni | null; onZavrit: (potvrzeno: boolean) => void }) {
  const { vyresit } = useUpozorneni();
  const [poznamka, setPoznamka] = useState('');
  const reakce = useReakce(u?.id, 'vyreseno');
  const busy = !!reakce?.ceka;
  useEffect(() => setPoznamka(''), [u?.id]);
  async function potvrdit() {
    if (u && !busy && await vyresit(u, poznamka)) onZavrit(true);
  }
  return (
    <List
      otevreno={u != null}
      onZavrit={() => onZavrit(false)}
      nadpis={u?.domov ? 'Vyřešit upozornění z domova' : 'Vyřešeno'}
      popis={u ? `${popisMedvidka(u)}. Nepovinná poznámka se uloží k upozornění.` : undefined}
      pata={
        <>
          <Tlacitko onClick={() => onZavrit(false)}>Zrušit</Tlacitko>
          <Tlacitko varianta="primarni" nacita={busy} ikona={<Check aria-hidden />} onClick={() => void potvrdit()}>Vyřešeno</Tlacitko>
        </>
      }
    >
      {reakce?.ceka === false && <p className="pruh spojeni" role="alert">{reakce.chyba}</p>}
      <div className="pole">
        <label htmlFor="poznamka-vyreseni">Poznámka</label>
        <textarea id="poznamka-vyreseni" className="vstup" rows={3} maxLength={300} readOnly={busy} value={poznamka} onChange={(e) => setPoznamka(e.target.value)} />
      </div>
    </List>
  );
}

function ProsbaPruh({ u, zarizeni, onVyresit }: { u: Upozorneni; zarizeni?: Device; onVyresit: () => void }) {
  const { jduTam } = useUpozorneni();
  const ted = useTed();
  const zobrazeno = useRef(Date.now());
  const [busy, setBusy] = useState(false);
  const vzkaz = textUpozorneni(u);
  const IkonaUpozorneni = ikonaKomponenta(u) ?? HandHelping;
  const maPodrobnosti = Boolean(
    (u.vzkaz?.trim() && u.vzkaz.trim() !== vzkaz)
    || (u.popis?.trim() && u.popis.trim() !== vzkaz)
    || u.citace?.trim(),
  );
  const kde = mimoNavstevu(u) ? popisMedvidka(u) : [nazevMedvidka(u.nazev_zarizeni), u.umisteni, dite(zarizeni)].filter(Boolean).join(', ');

  if (u.stav !== 'nove') {
    return (
      <section className="pruh vyrizuje" aria-label={`Dítě prosí: ${vzkaz}`}>
        <div className="pruh-radek">
          <IkonaUpozorneni aria-hidden />
          <div>
            <p><b style={{ color: 'var(--ink)' }}>{vzkaz}</b></p>
            <p style={{ fontSize: 'var(--t-s)' }}>{kde}. Vyřizuje {u.jde_kdo ?? 'někdo ze sester'}{u.jde_cas ? ` od ${hhmm(u.jde_cas)}` : ''}.</p>
          </div>
        </div>
        {maPodrobnosti ? (
          <details>
            <summary style={{ minHeight: '44px', display: 'flex', alignItems: 'center', cursor: 'pointer', fontWeight: 600 }}>Podrobnosti</summary>
            {u.vzkaz?.trim() && u.vzkaz.trim() !== vzkaz ? <p>{u.vzkaz}</p> : null}
            {u.popis?.trim() && u.popis.trim() !== vzkaz ? <p>{u.popis}</p> : null}
            {u.citace?.trim() ? <q>{u.citace.trim()}</q> : null}
          </details>
        ) : null}
        <Tlacitko male ikona={<Check aria-hidden size={18} />} onClick={onVyresit}>Vyřešeno</Tlacitko>
      </section>
    );
  }
  return (
    <section className="pruh prosba" role="alert" aria-label={`Dítě prosí: ${vzkaz}`}>
      <div>
        <small>Dítě prosí, {kde}, <span aria-hidden>před {jakDlouho(u.cas, ted)}</span></small>
        <strong style={{ display: 'flex', alignItems: 'flex-start', gap: '0.5rem' }}>
          <IkonaUpozorneni aria-hidden size={20} style={{ flexShrink: 0 }} />
          <span>{vzkaz}</span>
        </strong>
        {maPodrobnosti ? (
          <details>
            <summary style={{ minHeight: '44px', display: 'flex', alignItems: 'center', cursor: 'pointer' }}>Podrobnosti</summary>
            {u.vzkaz?.trim() && u.vzkaz.trim() !== vzkaz ? <p>{u.vzkaz}</p> : null}
            {u.popis?.trim() && u.popis.trim() !== vzkaz ? <p>{u.popis}</p> : null}
            {u.citace?.trim() ? <q>{u.citace.trim()}</q> : null}
          </details>
        ) : null}
      </div>
      <Tlacitko
        varianta="primarni"
        cele
        nacita={busy}
        ikona={<HandHelping aria-hidden />}
        onClick={async () => {
          if (busy || Date.now() - zobrazeno.current < POJISTKA_MS) return;
          setBusy(true);
          await jduTam(u);
          setBusy(false);
        }}
      >
        Vyřizuji
      </Tlacitko>
    </section>
  );
}

/** Prosby dětí, přivolání „na cestě“ a zablokovaný zvuk. Nahoře na každé hlavní obrazovce. */
export function Pruhy() {
  const { probihajici, prosby, zvuk, privolani } = useUpozorneni();
  const { snapshot } = useLive();
  const { zamceno } = useUcet();
  const [vyresitId, setVyresit] = useState<string | null>(null);
  const vyresit = !zamceno && vyresitId
    ? probihajici.find((u) => u.id === vyresitId) ?? prosby.find((u) => u.id === vyresitId) ?? null
    : null;
  useEffect(() => { if (!vyresit) setVyresit(null); }, [vyresit]);
  const zarizeni = (id: string) => (zamceno ? undefined : snapshot?.zarizeni.find((d) => d.id === id));
  const nic = probihajici.length === 0 && prosby.length === 0 && zvuk === 'pripraven';
  if (nic) return null;

  return (
    <div className="pruhy">
      {zvuk !== 'pripraven' && privolani.length === 0 ? (
        <div className="pruh zvuk" role="status">
          <VolumeX aria-hidden />
          <p>{zvuk === 'nepodporovano' ? BEZ_ZVUKU : 'Zvuk přivolání je vypnutý'}</p>
          {zvuk === 'zablokovano' ? <Tlacitko male onClick={zapnoutZvuk}>Zapnout</Tlacitko> : null}
        </div>
      ) : null}
      {prosby.map((u) => <ProsbaPruh key={u.id} u={u} zarizeni={mimoNavstevu(u) ? undefined : zarizeni(u.zarizeni)} onVyresit={() => setVyresit(u.id)} />)}
      {probihajici.map((u) => {
        const d = mimoNavstevu(u) ? undefined : zarizeni(u.zarizeni);
        const Ikona = mimoNavstevu(u) ? Hand : DoorOpen;
        return (
          <section key={u.id} className="pruh jde" aria-label={u.domov ? 'Převzaté upozornění z domova' : u.neurcene ? 'Převzaté přivolání bez ověřené návštěvy' : u.predchozi ? 'Převzaté přivolání z dřívější návštěvy' : 'Přivolání, na které se jde'}>
            <div className="pruh-radek">
              <Ikona aria-hidden />
              <div>
                <p><b>{mimoNavstevu(u) ? 'Převzal/a' : 'Jde'} {u.jde_kdo ?? u.prevzal ?? 'někdo ze sester'}</b>{u.jde_cas ? ` od ${hhmm(u.jde_cas)}` : ''}</p>
                <p style={{ fontSize: 'var(--t-s)' }}>{u.domov ? `Upozornění z domova – ${popisMedvidka(u)}` : u.predchozi ? popisMedvidka(u) : [nazevMedvidka(u.nazev_zarizeni), u.umisteni, dite(d)].filter(Boolean).join(', ')}</p>
              </div>
            </div>
            {zamceno ? null : <Tlacitko male ikona={<Check aria-hidden size={18} />} onClick={() => setVyresit(u.id)}>Vyřešeno</Tlacitko>}
          </section>
        );
      })}
      <VyreseniList key={vyresit?.id} u={vyresit} onZavrit={() => setVyresit(null)} />
    </div>
  );
}
