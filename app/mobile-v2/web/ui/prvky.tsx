/** Stavební prvky mobilní aplikace. Vzhled je v app.css, tady jen chování a přístupnost. */
import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Delete } from 'lucide-react';
import type { PredaniMedvidka } from '@client/hooks/usePredani';
import { usePriSkryti } from '@client/ucty/heslo';
import { useUcet } from '@client/ucty/ucet';
import { nativni } from '../lib/native';
import { useZpet } from '../lib/stav';

/* ------------------------------------------------------------------ kruh medvídka */

export type StavKruhu = 'online' | 'offline' | 'chyba';

/**
 * Kruh = LED medvídka. Zelený, když je medvídek připojený, šedý přerušovaný offline, červený při chybě.
 * Když medvídek mluví nebo poslouchá, oběhne ho světlo jako na skutečném plyšákovi.
 */
export function Kruh({ nazev, stav, mluvi = false, velky = false }: { nazev: string; stav: StavKruhu; mluvi?: boolean; velky?: boolean }) {
  return (
    <span className={velky ? 'ring velky' : 'ring'} data-stav={stav} data-mluvi={mluvi && stav === 'online' ? '' : undefined} aria-hidden>
      <svg viewBox="0 0 48 48">
        <circle className="ring-zaklad" cx="24" cy="24" r="21" />
        <circle className="ring-oblouk" cx="24" cy="24" r="21" />
      </svg>
      <span className="ring-pismeno">{(nazev.trim()[0] ?? '?').toUpperCase()}</span>
    </span>
  );
}

/* ------------------------------------------------------------------ tlačítko */

type Varianta = 'primarni' | 'nebezpecne' | 'nebezpecne plne' | 'tiche' | '';

export function Tlacitko({
  varianta = '',
  velke = false,
  cele = false,
  male = false,
  nacita = false,
  ikona,
  children,
  className = '',
  onClick,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { varianta?: Varianta; velke?: boolean; cele?: boolean; male?: boolean; nacita?: boolean; ikona?: ReactNode }) {
  const tridy = ['btn', varianta, velke && 'velke', cele && 'cele', male && 'male', className].filter(Boolean).join(' ');
  return (
    <button
      type="button"
      {...rest}
      className={tridy}
      disabled={rest.disabled || nacita}
      aria-busy={nacita || undefined}
      onClick={(e) => {
        nativni.hmat('tap');
        onClick?.(e);
      }}
    >
      {nacita ? <span className="tocitko" aria-hidden /> : ikona}
      {children}
    </button>
  );
}

/* ------------------------------------------------------------------ přepínač a volby */

export function Prepinac({ zapnuto, onZmena, children, popis }: { zapnuto: boolean; onZmena: (v: boolean) => void; children: ReactNode; popis?: ReactNode }) {
  return (
    <button type="button" role="switch" aria-checked={zapnuto} className="prepinac" onClick={() => { nativni.hmat('tap'); onZmena(!zapnuto); }}>
      <span>
        {children}
        {popis ? <small>{popis}</small> : null}
      </span>
      <span className="prepinac-palec" aria-hidden />
    </button>
  );
}

/** Řada tlačítek pro výběr jedné možnosti (vyšetření, jazyk). */
export function Volby<T extends string>({ nazev, hodnota, moznosti, onZmena, zakazano }: { nazev: string; hodnota: T; moznosti: { value: T; label: string }[]; onZmena: (v: T) => void; zakazano?: boolean }) {
  const id = useId();
  return (
    <div className="pole">
      <span className="pole-nazev" id={id}>{nazev}</span>
      <div className="volby" role="group" aria-labelledby={id}>
        {moznosti.map((m) => (
          <button key={m.value} type="button" aria-pressed={m.value === hodnota} disabled={zakazano} onClick={() => { nativni.hmat('tap'); onZmena(m.value); }}>
            {m.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Pole({ nazev, chyba, napoveda, children, htmlFor }: { nazev: string; chyba?: string; napoveda?: ReactNode; children: ReactNode; htmlFor: string }) {
  return (
    <div className="pole">
      <label htmlFor={htmlFor}>{nazev}</label>
      {children}
      {chyba ? <p className="chyba" role="alert">{chyba}</p> : napoveda ? <small>{napoveda}</small> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ spodní list */

export function List({
  otevreno,
  onZavrit,
  nadpis,
  popis,
  pata,
  children,
}: {
  otevreno: boolean;
  onZavrit: () => void;
  nadpis: string;
  popis?: ReactNode;
  pata?: ReactNode;
  children?: ReactNode;
}) {
  const id = useId();
  const koren = useRef<HTMLDivElement>(null);
  const zavrit = useRef(onZavrit);
  zavrit.current = onZavrit;
  useZpet(otevreno, onZavrit);
  useEffect(() => {
    if (!otevreno) return;
    const predtim = document.activeElement as HTMLElement | null;
    // fokus na nadpis, ne do prvního pole: klávesnice nevyskočí dřív, než si sestra list přečte
    koren.current?.querySelector<HTMLElement>('[data-fokus]')?.focus();
    const klavesy = (e: KeyboardEvent) => {
      const list = koren.current;
      if (!list || list.closest('[hidden]')) return;
      if (e.key === 'Escape') zavrit.current();
      if (e.key !== 'Tab') return;
      const prvky = Array.from(list.querySelectorAll<HTMLElement>(
        'button:enabled, input:enabled, textarea:enabled, select:enabled, summary, a[href], [tabindex="0"]',
      )).filter((p) => p.tabIndex >= 0 && p.getClientRects().length);
      const prvni = prvky[0];
      const posledni = prvky[prvky.length - 1];
      if (!prvni || !list.contains(e.target as Node) || (e.shiftKey
        ? e.target === prvni || e.target === list.querySelector('[data-fokus]')
        : e.target === posledni)) {
        e.preventDefault();
        ((e.shiftKey ? posledni : prvni) ?? list).focus();
      }
    };
    document.addEventListener('keydown', klavesy);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', klavesy);
      document.body.style.overflow = '';
      predtim?.focus?.();
    };
  }, [otevreno]);
  if (!otevreno) return null;
  return (
    <>
      <div className="list-pozadi" onClick={onZavrit} aria-hidden />
      <div ref={koren} className="list" role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1}>
        <div className="list-hlava">
          <h2 id={id} tabIndex={-1} data-fokus>{nadpis}</h2>
          {popis ? <p>{popis}</p> : null}
        </div>
        {children ? <div className="list-telo">{children}</div> : null}
        {pata ? <div className="list-pata">{pata}</div> : null}
      </div>
    </>
  );
}

/* ------------------------------------------------------------------ PIN */

/** Čtyři číslice velkou klávesnicí. Po čtvrté číslici se odešle samo. */
export function PinKlavesnice({ onHotovo, chyba, zaneprazdneno }: { onHotovo: (pin: string) => void; chyba?: string; zaneprazdneno?: boolean }) {
  const [pin, setPinStav] = useState('');
  const pinRef = useRef('');
  const setPin = (p: string) => {
    pinRef.current = p;
    setPinStav(p);
  };
  usePriSkryti(() => setPin(''));
  const [tres, setTres] = useState(0);
  useEffect(() => {
    if (chyba) {
      setPin('');
      setTres((n) => n + 1);
      nativni.hmat('varovani');
    }
  }, [chyba]);
  const hotovoRef = useRef(onHotovo);
  hotovoRef.current = onHotovo;
  useEffect(() => {
    if (pin.length !== 4) return;
    const t = window.setTimeout(() => {
      if (pinRef.current !== pin || document.hidden) return;
      setPin('');
      hotovoRef.current(pin);
    }, 80);
    return () => window.clearTimeout(t);
  }, [pin]);
  const pridat = useCallback(
    (c: string) => {
      if (zaneprazdneno || pinRef.current.length >= 4) return;
      nativni.hmat('tap');
      const dalsi = pinRef.current + c;
      setPin(dalsi);
    },
    [zaneprazdneno],
  );
  const smazat = () => setPin(pinRef.current.slice(0, -1));
  useEffect(() => {
    const klavesy = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) pridat(e.key);
      else if (e.key === 'Backspace') setPin(pinRef.current.slice(0, -1));
    };
    window.addEventListener('keydown', klavesy);
    return () => window.removeEventListener('keydown', klavesy);
  }, [pridat]);
  return (
    <div className="volani-pin">
      <div className="pin-tecky" key={tres} data-chyba={chyba ? '' : undefined} role="status" aria-label={`Zadáno ${pin.length} ze 4 číslic`}>
        {[0, 1, 2, 3].map((i) => <i key={i} className={i < pin.length ? 'plna' : ''} />)}
      </div>
      {chyba ? <p role="alert" style={{ textAlign: 'center', fontWeight: 600 }}>{chyba}</p> : null}
      <div className="klavesnice">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((c) => (
          <button key={c} type="button" disabled={zaneprazdneno} onClick={() => pridat(c)}>{c}</button>
        ))}
        <span className="prazdna" />
        <button type="button" disabled={zaneprazdneno} onClick={() => pridat('0')}>0</button>
        <button type="button" className="smazat" aria-label="Smazat číslici" disabled={zaneprazdneno} onClick={smazat}>
          <Delete aria-hidden />
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ oznámení */

/** Výsledek předání zůstává čitelný i po zavření listu, bez časového limitu. */
export function StavPredani({ predani }: { predani: PredaniMedvidka }) {
  const posledni = useRef<HTMLDivElement>(null);
  const zprava = predani.zpravy.at(-1);
  useEffect(() => {
    if (zprava && !document.querySelector('[aria-modal="true"]')) {
      posledni.current?.scrollIntoView({ block: 'center' });
    }
  }, [zprava?.id, zprava?.text]);
  return predani.zpravy.map(({ id, nazev, text, zaostava, zavrit }) => (
    <div key={id} className="pruh zvuk" ref={id === zprava?.id ? posledni : undefined}>
      <p role="status" style={{ overflowWrap: 'anywhere' }}>
        <strong>{nazev}</strong> · {text}
        {zaostava && ' Pokud se přehled nezmění, obnovte stránku a zkontrolujte medvídka.'}
      </p>
      {zavrit ? <Tlacitko male varianta="tiche" onClick={zavrit} aria-label={`Skrýt oznámení pro medvídka ${nazev}`}>Skrýt</Tlacitko> : null}
    </div>
  ));
}

export interface Toast {
  id: number;
  text: string;
  ton: 'ok' | 'info' | 'danger';
}

type Oznamit = (t: Omit<Toast, 'id'>) => void;
const ToastCtx = createContext<Oznamit>(() => undefined);

/** Odpověď na požadavek zavřené obrazovky nesmí promluvit do další návštěvy. */
export function useOznam(): Oznamit {
  const oznam = useContext(ToastCtx);
  const aktivni = useRef(false);
  useLayoutEffect(() => {
    aktivni.current = true;
    return () => { aktivni.current = false; };
  }, []);
  return useCallback<Oznamit>((t) => { if (aktivni.current) oznam(t); }, [oznam]);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasty, setToasty] = useState<Toast[]>([]);
  const { zamceno } = useUcet();
  // Brána při změně oprávnění nebo zámku zahodí celý zásobník včetně časovačů.
  const casovace = useRef(new Set<number>());
  useLayoutEffect(() => {
    const aktivni = casovace.current;
    return () => {
      aktivni.forEach((id) => window.clearTimeout(id));
      aktivni.clear();
    };
  }, []);
  const ukazat = useCallback<Oznamit>((t) => {
    if (zamceno) return;
    const id = window.setTimeout(() => {
      casovace.current.delete(id);
      setToasty((l) => l.filter((x) => x.id !== id));
    }, t.ton === 'danger' ? 8000 : 4500);
    casovace.current.add(id);
    setToasty((l) => [...l.slice(-2), { ...t, id }]);
    if (t.ton === 'danger') nativni.hmat('varovani');
  }, [zamceno]);
  return (
    <ToastCtx.Provider value={ukazat}>
      {children}
      {!zamceno ? <div className="toasty" role="status" aria-live="polite">
        {toasty.map((t) => (
          <div key={t.id} className="toast" data-ton={t.ton}>
            <span>{t.text}</span>
          </div>
        ))}
      </div> : null}
    </ToastCtx.Provider>
  );
}
