/**
 * Brána: nic z aplikace se neukáže bez přihlášení.
 *   načítání / centrum neodpovídá → přihlášení → povinná změna hesla → aplikace (+ zámek po 15 min nečinnosti).
 * Přivolání sestry leží nad zámkem (viz Volani.tsx), takže zvoní i na zamčené obrazovce.
 */
import { useEffect, useId, useLayoutEffect, useState, type ReactNode } from 'react';
import { Eye, EyeOff, LockKeyhole, Server } from 'lucide-react';
import { DLOUHE_HESLO, PrihlasovaciCislo, prilisDlouheHeslo } from '@shared/ucty';
import { BEZ_SPOJENI, useLive, vypadek } from '@client/hooks/useLive';
import { snapshotRekl, textChyby, ucet, useObnoveniUctu, useUcet } from '@client/ucty/ucet';
import { usePriSkryti, useViditelnostHesla } from '@client/ucty/heslo';
import { nativni } from '../lib/native';
import { UpozorneniProvider, useUpozorneni } from '../lib/upozorneni';
import { Pole, PinKlavesnice, Tlacitko, ToastProvider } from '../ui/prvky';
import { Logo } from '../ui/Logo';

function Znak() {
  return <Logo />;
}

function Stranka({ nadpis, uvod, children }: { nadpis: string; uvod?: ReactNode; children?: ReactNode }) {
  return (
    <div className="brana">
      <Znak />
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        <h1>{nadpis}</h1>
        {uvod ? <p className="uvod">{uvod}</p> : null}
      </div>
      {children}
    </div>
  );
}

/** Zobrazíme jen první chybu. Po zobrazení klávesnice má zůstat u pole i vysvětlení. */
export function useChybaPole() {
  const [chyba, nastavit] = useState<{ id: string; text: string }>();
  useLayoutEffect(() => {
    if (!chyba || document.hidden) return;
    const pole = document.getElementById(chyba.id);
    if (!pole || pole.closest('[hidden], [inert]')) return;
    pole.focus({ preventScroll: true });
    pole.closest('.pole, .volani-pin')?.scrollIntoView({ block: 'nearest' });
  }, [chyba]);
  return {
    odmitnuti: chyba,
    pro: (id: string) => chyba?.id === id ? chyba.text : undefined,
    ohlasit: (id: string, text: string) => nastavit({ id, text }),
    zrusit: () => nastavit(undefined),
  };
}

function HesloVstup({ id, nazev, napoveda, kontrola, hodnota, onZmena, autoComplete, autoFocus, disabled }: {
  id: string; nazev?: string; napoveda?: string; kontrola: ReturnType<typeof useChybaPole>; hodnota: string;
  onZmena: (v: string) => void; autoComplete: string; disabled?: boolean; autoFocus?: boolean;
}) {
  const [videt, setVidet] = useViditelnostHesla(hodnota, onZmena);
  const { odmitnuti } = kontrola;
  const chyba = kontrola.pro(id);
  const akce = videt ? 'Skrýt' : 'Ukázat';
  // Každé odmítnutí skryje všechna hesla ve formuláři, i když se opakuje stejná chyba.
  useLayoutEffect(() => { if (odmitnuti) setVidet(false); }, [odmitnuti, setVidet]);
  return (
    <Pole nazev={nazev ?? 'Heslo'} htmlFor={id} napoveda={napoveda} chyba={chyba}>
      <div style={{ position: 'relative' }}>
        <input
          id={id}
          aria-invalid={!!chyba}
          aria-description={chyba}
          className="vstup"
          type={videt ? 'text' : 'password'}
          disabled={disabled}
          value={hodnota}
          onChange={(e) => onZmena(e.target.value)}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          autoFocus={autoFocus}
          style={{ paddingRight: '3.25rem' }}
        />
        <button
          type="button"
          className="back"
          style={{ position: 'absolute', right: '0.25rem', top: '0.25rem', margin: 0 }}
          aria-label={nazev ? `${akce} – ${nazev}` : `${akce} heslo`}
          disabled={disabled}
          aria-pressed={videt}
          onClick={() => setVidet((v) => !v)}
        >
          {videt ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </button>
      </div>
    </Pole>
  );
}

/* ------------------------------------------------------------------ přihlášení */

function PrihlaseniForm({ priOdesilani }: { priOdesilani?: (busy: boolean) => void }) {
  const { oznameni } = useUcet();
  const idC = useId();
  const idH = useId();
  const [cislo, setCislo] = useState('');
  usePriSkryti(() => setCislo(''));
  const [heslo, setHeslo] = useState('');
  const chyba = useChybaPole();
  const [busy, setBusy] = useState(false);

  async function odeslat() {
    if (busy) return;
    const vstup = PrihlasovaciCislo.safeParse(cislo);
    if (!vstup.success) return chyba.ohlasit(idC, vstup.error.issues[0].message);
    if (!heslo) return chyba.ohlasit(idH, 'Zadejte heslo.');
    if (prilisDlouheHeslo(heslo)) return chyba.ohlasit(idH, DLOUHE_HESLO);
    chyba.zrusit();
    setBusy(true);
    priOdesilani?.(true);
    setHeslo('');
    try {
      await ucet.prihlasit(vstup.data, heslo);
    } catch (e) {
      chyba.ohlasit(idH, textChyby(e, 'Přihlášení se nepodařilo. Zkuste to znovu.'));
    } finally {
      priOdesilani?.(false);
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); void odeslat(); }}>
      {oznameni ? <p className="pruh prosba" role="status">{oznameni}</p> : null}
      <Pole nazev="Osobní číslo" htmlFor={idC} chyba={chyba.pro(idC)}>
        <input disabled={busy} id={idC} className="vstup" value={cislo} onChange={(e) => { setCislo(e.target.value); chyba.zrusit(); }}
          aria-invalid={!!chyba.pro(idC)} aria-description={chyba.pro(idC)} autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      </Pole>
      <HesloVstup disabled={busy} id={idH} kontrola={chyba} hodnota={heslo} onZmena={(v) => { setHeslo(v); chyba.zrusit(); }} autoComplete="current-password" />
      <Tlacitko type="submit" varianta="primarni" velke cele nacita={busy}>Přihlásit</Tlacitko>
    </form>
  );
}

/** Znovu ověřit adresu z instalace. Návrat na úvodní obrazovku vymaže místní přihlášení. */
function CentrumRadek() {
  if (!nativni.dostupne()) return null;
  return (
    <div className="seznam">
      <button type="button" className="radek-nastaveni" onClick={() => nativni.zmenitCentrum()}>
        <Server aria-hidden />
        <span>
          Obnovit připojení
          <small>{nativni.adresa()}</small>
          <small>Zruší přihlášení v telefonu.</small>
        </span>
      </button>
    </div>
  );
}

function Prihlaseni() {
  return (
    <Stranka nadpis="Přihlášení" uvod="Stejné osobní číslo a heslo jako na počítači na sesterně.">
      <CentrumRadek />
      <PrihlaseniForm />
    </Stranka>
  );
}

/* ------------------------------------------------------------------ povinná změna hesla */

function ZmenaHesla() {
  const { uzivatel } = useUcet();
  const [stare, setStare] = useState('');
  const [nove, setNove] = useState('');
  const [nove2, setNove2] = useState('');
  const chyba = useChybaPole();
  const [busy, setBusy] = useState(false);
  const ids = [useId(), useId(), useId()];

  async function odeslat() {
    if (busy) return;
    if (!stare) return chyba.ohlasit(ids[0], 'Zadejte dočasné heslo.');
    if (prilisDlouheHeslo(stare)) return chyba.ohlasit(ids[0], DLOUHE_HESLO);
    if (prilisDlouheHeslo(nove)) return chyba.ohlasit(ids[1], DLOUHE_HESLO);
    if (nove === stare) return chyba.ohlasit(ids[1], 'Nové heslo musí být jiné než současné.');
    if (nove.length < 8) return chyba.ohlasit(ids[1], 'Nové heslo musí mít aspoň 8 znaků.');
    if (prilisDlouheHeslo(nove2)) return chyba.ohlasit(ids[2], DLOUHE_HESLO);
    if (nove !== nove2) return chyba.ohlasit(ids[2], 'Nová hesla se neshodují.');
    chyba.zrusit();
    setBusy(true);
    setStare('');
    setNove('');
    setNove2('');
    try {
      await ucet.zmenitHeslo(stare, nove);
    } catch (e) {
      chyba.ohlasit(ids[0], textChyby(e, 'Heslo se nepodařilo změnit.'));
      setBusy(false);
    }
  }

  return (
    <Stranka nadpis="Nastavte si vlastní heslo" uvod={`${uzivatel?.jmeno ?? ''}, dočasné heslo platí jen pro první přihlášení.`}>
      <form onSubmit={(e) => { e.preventDefault(); void odeslat(); }}>
        <HesloVstup nazev="Dočasné heslo" disabled={busy} id={ids[0]} kontrola={chyba} hodnota={stare}
          onZmena={(v) => { setStare(v); chyba.zrusit(); }} autoComplete="current-password" autoFocus />
        <HesloVstup nazev="Nové heslo" napoveda="Aspoň 8 znaků." disabled={busy} id={ids[1]} kontrola={chyba} hodnota={nove}
          onZmena={(v) => { setNove(v); chyba.zrusit(); }} autoComplete="new-password" />
        <HesloVstup nazev="Nové heslo znovu" disabled={busy} id={ids[2]} kontrola={chyba} hodnota={nove2}
          onZmena={(v) => { setNove2(v); chyba.zrusit(); }} autoComplete="new-password" />
        <Tlacitko type="submit" varianta="primarni" velke cele nacita={busy}>Uložit heslo</Tlacitko>
        <Tlacitko varianta="tiche" onClick={() => void ucet.odhlasit()}>Odhlásit</Tlacitko>
      </form>
    </Stranka>
  );
}

/* ------------------------------------------------------------------ zámek obrazovky */

function Zamek({ bezSpojeni = false }: { bezSpojeni?: boolean }) {
  const { uzivatel } = useUcet();
  const maPin = uzivatel?.ma_pin ?? false;
  const [rezim, setRezim] = useState<'pin' | 'heslo' | 'prepnout'>(maPin ? 'pin' : 'heslo');
  const [heslo, setHeslo] = useState('');
  const chyba = useChybaPole();
  const [busy, setBusy] = useState(false);
  const idH = useId();

  async function odemknout(b: { pin: string } | { heslo: string }) {
    if (busy) return;
    if ('heslo' in b) {
      if (!b.heslo) return chyba.ohlasit(idH, 'Zadejte heslo.');
      if (prilisDlouheHeslo(b.heslo)) return chyba.ohlasit(idH, DLOUHE_HESLO);
    }
    setHeslo('');
    setBusy(true);
    chyba.zrusit();
    try {
      await ucet.odemknout(b);
    } catch (e) {
      chyba.ohlasit(idH, textChyby(e, 'Odemčení se nezdařilo. Zkuste to znovu.'));
      setBusy(false);
    }
  }

  function zmenitRezim(dalsi: typeof rezim) {
    if (busy) return;
    setHeslo('');
    chyba.zrusit();
    setRezim(dalsi);
  }

  const krestni = uzivatel?.jmeno.split(' ')[0] ?? '';
  return (
    <div className="zamek" role="dialog" aria-modal="true" aria-label="Obrazovka je zamčená">
      <Stranka
        nadpis={rezim === 'prepnout' ? 'Jiný uživatel' : `Zamčeno, ${krestni}`}
        uvod={rezim === 'prepnout' ? 'Předchozí uživatel bude odhlášen.' : 'Po 15 minutách bez používání se aplikace zamkne, ať údaje o dětech nevidí nikdo cizí.'}
      >
        {bezSpojeni && <p className="pruh spojeni" role="alert">{BEZ_SPOJENI}</p>}
        {rezim === 'pin' ? (
          <PinKlavesnice onHotovo={(pin) => void odemknout({ pin })} chyba={chyba.pro(idH)} zaneprazdneno={busy} />
        ) : rezim === 'heslo' ? (
          <form onSubmit={(e) => { e.preventDefault(); void odemknout({ heslo }); }}>
            <HesloVstup disabled={busy} id={idH} kontrola={chyba} hodnota={heslo}
              onZmena={(v) => { setHeslo(v); chyba.zrusit(); }} autoComplete="current-password" autoFocus />
            <Tlacitko type="submit" varianta="primarni" velke cele nacita={busy} ikona={<LockKeyhole aria-hidden />}>Odemknout</Tlacitko>
          </form>
        ) : (
          <PrihlaseniForm priOdesilani={setBusy} />
        )}
        <div className="radky-akci vzhuru">
          {rezim !== 'pin' && maPin ? <Tlacitko varianta="tiche" disabled={busy} onClick={() => zmenitRezim('pin')}>Odemknout PINem</Tlacitko> : null}
          {rezim !== 'heslo' ? <Tlacitko varianta="tiche" disabled={busy} onClick={() => zmenitRezim('heslo')}>Odemknout heslem</Tlacitko> : null}
          {rezim !== 'prepnout' ? <Tlacitko varianta="tiche" disabled={busy} onClick={() => zmenitRezim('prepnout')}>Jiný uživatel</Tlacitko> : null}
        </div>
      </Stranka>
    </div>
  );
}

/* ------------------------------------------------------------------ načítání a výpadek */

function Nacitani({ nedostupny }: { nedostupny: boolean }) {
  const { zkousim, znovu } = useObnoveniUctu(nedostupny);
  if (!nedostupny) return <Stranka nadpis="Ověřuji přihlášení…" />;
  return (
    <Stranka nadpis="Centrum neodpovídá" uvod="Ověřte, že je telefon na Wi-Fi oddělení a HUGO Centrum běží. Spojení zkoušíme obnovit automaticky.">
      <p className="pruh prosba" role="alert">{BEZ_SPOJENI}</p>
      <Tlacitko varianta="primarni" velke cele nacita={zkousim} onClick={znovu}>Zkusit znovu</Tlacitko>
      <CentrumRadek />
    </Stranka>
  );
}

function HlidacZamku({ children }: { children: ReactNode }) {
  const zive = useLive();
  const { snapshot } = zive;
  const ucet = useUcet();
  const { privolani } = useUpozorneni();
  const zamceno = snapshot?.zamceno;
  // Zámek ze živého spojení platí už před vykreslením dalšího snímku.
  useLayoutEffect(() => snapshotRekl(zamceno), [zamceno]);
  // Při zámku zahodit i rozepsaný formulář a seznam pacientů. Přivolání práci jen přeruší.
  if (ucet.zamceno) return privolani.length ? null : <Zamek bezSpojeni={vypadek(zive)} />;
  if (zamceno) return null;
  return (
    <div hidden={privolani.length > 0}>
      {vypadek(zive) && <div className="pruh spojeni" role="alert" style={{ margin: 'calc(var(--safe-t) + 0.75rem) 1rem 0' }}>{BEZ_SPOJENI}</div>}
      {children}
    </div>
  );
}

export function Brana({ children, nadZamkem }: { children: ReactNode; nadZamkem: ReactNode }) {
  const u = useUcet();
  const prihlasen = Boolean(u.uzivatel) && !u.prvniSpusteni;
  // Nativní hlídání přivolání se zapne hned po přihlášení, ne až při další kontrole cookie.
  useEffect(() => {
    if (u.nacteno && !u.nedostupny) nativni.relace(prihlasen);
  }, [prihlasen, u.nacteno, u.nedostupny]);

  if (!u.nacteno || u.nedostupny) return <Nacitani nedostupny={u.nedostupny} />;
  if (u.prvniSpusteni) {
    return <Stranka nadpis="Centrum zatím nemá účty" uvod="Prvního správce vytvořte na počítači HUGO Centra. Pak se tady přihlásíte svým osobním číslem." />;
  }
  if (!u.uzivatel) return <Prihlaseni />;
  if (u.uzivatel.musi_zmenit_heslo) return u.zamceno
    ? <Zamek key={u.revizePohledu} /> : <ZmenaHesla key={u.revizePohledu} />;
  // Živé spojení a přivolání až po přihlášení: bez relace by server spojení jen odmítal.
  return (
    <ToastProvider key={JSON.stringify([u.revizePohledu, u.uzivatel.id, u.uzivatel.role, u.uzivatel.oddeleni, u.zamceno])}>
      <UpozorneniProvider>
        <HlidacZamku>{children}</HlidacZamku>
        {nadZamkem}
      </UpozorneniProvider>
    </ToastProvider>
  );
}
