import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ArrowLeftRight, LockKeyhole, LockKeyholeOpen } from 'lucide-react';
import { PrihlasovaciCislo, ROLE_POPIS } from '@shared/ucty';
import { BEZ_SPOJENI, useLive, vypadek } from '../hooks/useLive';
import { Banner, Button, Field, TextInput } from '../ui';
import { blokovatAplikaci } from '../ui/overlay';
import { usePriSkryti } from './heslo';
import { HesloPole, Stranka, chybaHesla, chybaOdemknuti, useChybnePole } from './prvky';
import { textChyby, ucet, useUcet } from './ucet';

/**
 * Zámek obrazovky po 15 minutách nečinnosti. Zakrývá aplikaci (server zamčené relaci stejně neposílá údaje o dětech)
 * a odemyká se PINem nebo heslem přihlášeného. Na sdíleném počítači může přijít jiná sestra: „Přepnout uživatele“.
 * Přivolání sestry se nad zámkem ukazuje a zvoní dál (PrivolaniOverlay leží nad ním, bez údajů o dítěti).
 */
export function ZamekObrazovky() {
  const zive = useLive();
  const { uzivatel } = useUcet();
  const [rezim, setRezim] = useState<'odemknout' | 'prepnout'>('odemknout');
  const koren = useRef<HTMLDivElement>(null);

  useEffect(() => blokovatAplikaci(), []);
  useEffect(() => {
    // Obrazovka pod zámkem nesmí jít ovládat klávesnicí ani čtečkou
    const el = koren.current;
    if (!el) return;
    const hlidat = (e: FocusEvent) => {
      if (e.target instanceof Node && !el.contains(e.target) && !document.querySelector('[role="alertdialog"]')?.contains(e.target)) {
        el.querySelector<HTMLElement>('input, button')?.focus();
      }
    };
    document.addEventListener('focusin', hlidat);
    return () => document.removeEventListener('focusin', hlidat);
  }, []);

  if (!uzivatel) return null;

  return (
    <div ref={koren} role="dialog" aria-modal="true" aria-labelledby="zamek-nadpis" className="fixed inset-0 z-[70] overflow-y-auto bg-bg">
      <Stranka
        titulek="Obrazovka je zamčená"
        popis={rezim === 'odemknout' ? 'Po 15 minutách bez používání se obrazovka zamkne, ať údaje o dětech nevidí cizí lidé.' : 'Přihlaste se svým osobním číslem a heslem. Předchozí uživatel bude odhlášen.'}
      >
        <span id="zamek-nadpis" className="sr-only">Obrazovka je zamčená</span>
        {vypadek(zive) && <Banner tone="warn">{BEZ_SPOJENI}</Banner>}
        {rezim === 'odemknout' ? <Odemknout onPrepnout={() => setRezim('prepnout')} /> : <Prepnout onZpet={() => setRezim('odemknout')} />}
      </Stranka>
    </div>
  );
}

function Odemknout({ onPrepnout }: { onPrepnout: () => void }) {
  const { uzivatel } = useUcet();
  const maPin = uzivatel?.ma_pin ?? false;
  const [heslem, setHeslem] = useState(!maPin);
  const [kod, setKod] = useState('');
  const { formular, zameritChybu, odmitnuti } = useChybnePole();
  const [chyba, setChyba] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  usePriSkryti(() => setKod(''));

  async function odeslat(hodnota: string) {
    if (busy) return;
    const chybaVstupu = chybaOdemknuti(hodnota, !heslem);
    if (chybaVstupu) {
      setChyba(chybaVstupu);
      zameritChybu();
      return;
    }
    setBusy(true);
    setChyba(undefined);
    setKod('');
    try {
      await ucet.odemknout(heslem ? { heslo: hodnota } : { pin: hodnota });
    } catch (e) {
      setChyba(textChyby(e, 'Odemknutí se nezdařilo. Zkuste to znovu.'));
      setBusy(false);
    }
  }

  function zmenaKodu(v: string) {
    setKod(v);
    setChyba(undefined);
    // Při psaní počkáme na čtvrtou číslici. Vložený text vždy ověříme celý.
    if (!heslem && !/^[0-9]{0,3}$/.test(v)) void odeslat(v);
  }

  return (
    <form
      ref={formular}
      className="flex flex-col gap-4"
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        void odeslat(kod);
      }}
    >
      <div className="rounded border border-border bg-surface-2 px-3 py-2">
        <p className="font-medium">{uzivatel?.jmeno}</p>
        <p className="text-sm text-text-muted">
          {uzivatel ? ROLE_POPIS[uzivatel.role] : ''}
          {uzivatel && uzivatel.oddeleni.length > 0 ? `, ${uzivatel.oddeleni.join(', ')}` : ''}
        </p>
      </div>
      {heslem ? (
        <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Heslo" value={kod} onChange={zmenaKodu} autoComplete="current-password" error={chyba} autoFocus />
      ) : (
        <Field label="PIN" help="Čtyři číslice." error={chyba}>
          <TextInput
            disabled={busy}
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            value={kod}
            onChange={(e) => zmenaKodu(e.target.value)}
            className="text-center text-xl tracking-[0.5em] coarse:min-h-14"
            autoFocus
          />
        </Field>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" size="lg" loading={busy} icon={<LockKeyholeOpen className="h-4 w-4" />}>Odemknout</Button>
        <Button size="lg" disabled={busy} icon={<ArrowLeftRight className="h-4 w-4" />} onClick={onPrepnout}>Přepnout uživatele</Button>
      </div>
      {maPin ? (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setHeslem((v) => !v);
            setKod('');
            setChyba(undefined);
          }}
          className="self-start rounded text-sm text-accent underline underline-offset-4"
        >
          {heslem ? 'Odemknout PINem' : 'Odemknout heslem'}
        </button>
      ) : null}
    </form>
  );
}

function Prepnout({ onZpet }: { onZpet: () => void }) {
  const { formular, zameritChybu, odmitnuti } = useChybnePole();
  const [cislo, setCislo] = useState('');
  usePriSkryti(() => setCislo(''));
  const [chybaCisla, setChybaCisla] = useState<string>();
  const [heslo, setHeslo] = useState('');
  const [chybaPoleHesla, setChybaPoleHesla] = useState<string>();
  const [chyba, setChyba] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function odeslat() {
    if (busy) return;
    const vstup = PrihlasovaciCislo.safeParse(cislo);
    const chybaVstupu = chybaHesla(heslo);
    if (!vstup.success || chybaVstupu) {
      setChybaCisla(vstup.success ? undefined : vstup.error.issues[0].message);
      setChybaPoleHesla(vstup.success || heslo ? chybaVstupu : undefined);
      setChyba(undefined);
      zameritChybu();
      return;
    }
    setBusy(true);
    setChyba(undefined);
    setHeslo('');
    try {
      await ucet.prihlasit(vstup.data, heslo);
    } catch (e) {
      setHeslo('');
      setChyba(textChyby(e, 'Přihlášení se nepodařilo. Zkuste to znovu.'));
      setBusy(false);
    }
  }

  return (
    <form
      ref={formular}
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void odeslat();
      }}
    >
      <Field label="Osobní číslo" error={chybaCisla}>
        <TextInput disabled={busy} value={cislo} onChange={(e) => { setCislo(e.target.value); setChybaCisla(undefined); }}
          autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus />
      </Field>
      <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Heslo" value={heslo} error={chybaPoleHesla}
        onChange={(v) => { setHeslo(v); setChybaPoleHesla(undefined); }} autoComplete="current-password" />
      {chyba ? <p role="alert" className="font-medium text-danger-ink">{chyba}</p> : null}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" size="lg" loading={busy} icon={<LockKeyhole className="h-4 w-4" />}>Přihlásit</Button>
        <Button size="lg" disabled={busy} onClick={onZpet}>Zpět</Button>
      </div>
    </form>
  );
}
