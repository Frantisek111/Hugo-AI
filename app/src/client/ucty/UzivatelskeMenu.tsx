import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ChevronDown, Hash, KeyRound, Lock, LogOut, UserRound } from 'lucide-react';
import { CHYBNY_PIN, Pin, ROLE_POPIS } from '@shared/ucty';
import { Button, Dialog, useToast, cn } from '../ui';
import { HesloPole, chybaHesla, useChybnePole } from './prvky';
import { usePriSkryti } from './heslo';
import { textChyby, ucet, useUcet } from './ucet';
import { ZmenaHeslaForm } from './ZmenaHesla';

function Polozka({ icon, children, onClick }: { icon: ReactNode; children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      onClick={onClick}
      className="flex min-h-10 w-full items-center gap-2.5 rounded px-3 text-left hover:bg-surface-2 focus-visible:bg-surface-2 coarse:min-h-12"
    >
      {icon}
      {children}
    </button>
  );
}

/** Pin: nastavit, změnit nebo zrušit. Potvrzuje se heslem, ať PIN nezmění někdo u odemčeného počítače. */
function PinDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { uzivatel } = useUcet();
  const toast = useToast();
  const [pin, setPin] = useState('');
  const [heslo, setHeslo] = useState('');
  const [chyby, setChyby] = useState<{ pin?: string; heslo?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  usePriSkryti(() => { setPin(''); setHeslo(''); });
  const maPin = uzivatel?.ma_pin ?? false;
  const { formular, zameritChybu, odmitnuti } = useChybnePole();

  useEffect(() => {
    if (open) {
      setPin('');
      setHeslo('');
      setChyby({});
    }
  }, [open]);

  async function ulozit(zrusit: boolean) {
    if (busy) return;
    const e: typeof chyby = {};
    if (!zrusit && !Pin.safeParse(pin).success) e.pin = CHYBNY_PIN;
    const chybaPotvrzeni = chybaHesla(heslo, 'Pro potvrzení zadejte své heslo.');
    if (chybaPotvrzeni) e.heslo = chybaPotvrzeni;
    setChyby(e);
    if (Object.keys(e).length > 0) {
      zameritChybu();
      return;
    }
    setBusy(true);
    setPin('');
    setHeslo('');
    try {
      await ucet.nastavitPin(zrusit ? null : pin, heslo);
      toast.show({ tone: 'ok', text: zrusit ? 'PIN je zrušený. Odemykat budete heslem.' : 'PIN je nastavený. Zamčenou obrazovku odemknete jím.' });
      onClose();
    } catch (err) {
      setChyby({ server: textChyby(err, 'PIN se nepodařilo uložit.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={maPin ? 'Změnit PIN' : 'Nastavit PIN'}
      description="PIN o čtyřech číslicích slouží k rychlému odemknutí obrazovky. K přihlášení stále potřebujete heslo."
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>{busy ? 'Zavřít' : 'Zrušit'}</Button>
          {maPin ? <Button variant="danger" onClick={() => void ulozit(true)} loading={busy}>Zrušit PIN</Button> : null}
          <Button variant="primary" loading={busy} onClick={() => void ulozit(false)}>Uložit PIN</Button>
        </>
      }
    >
      <form
        ref={formular}
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          void ulozit(false);
        }}
      >
        <div className="flex flex-col gap-1.5">
          <label htmlFor="pin-novy" className="font-medium">Nový PIN</label>
          <input
            id="pin-novy"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            disabled={busy}
            value={pin}
            onChange={(e) => { setPin(e.target.value); setChyby((c) => ({ ...c, pin: undefined })); }}
            aria-invalid={chyby.pin ? true : undefined}
            aria-describedby={chyby.pin ? 'pin-novy-chyba' : undefined}
            autoFocus
            className={cn('min-h-9 w-40 rounded border bg-surface-1 px-3 text-center text-lg tracking-[0.4em] coarse:min-h-11', chyby.pin ? 'border-danger' : 'border-border-strong')}
          />
          {chyby.pin ? <p id="pin-novy-chyba" role="alert" className="text-sm font-medium text-danger-ink">{chyby.pin}</p> : null}
        </div>
        <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Vaše heslo" value={heslo} onChange={(v) => { setHeslo(v); setChyby((c) => ({ ...c, heslo: undefined })); }} autoComplete="current-password" error={chyby.heslo} />
        {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Dialog>
  );
}

/**
 * Jméno přihlášeného vpravo nahoře a menu: změnit heslo, nastavit PIN, zamknout obrazovku, odhlásit.
 * „Zamknout“ je pro sestru, která odchází od sdíleného počítače a nechce čekat 15 minut.
 */
export function UzivatelskeMenu() {
  const { uzivatel } = useUcet();
  const toast = useToast();
  const [otevrene, setOtevrene] = useState(false);
  const [dialog, setDialog] = useState<'heslo' | 'pin' | null>(null);
  const koren = useRef<HTMLDivElement>(null);
  const tlacitko = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!otevrene) return;
    const zavritMimo = (e: PointerEvent) => {
      if (koren.current && !koren.current.contains(e.target as Node)) setOtevrene(false);
    };
    document.addEventListener('pointerdown', zavritMimo);
    // první položka dostane fokus, ať jde menu ovládat šipkami
    koren.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', zavritMimo);
  }, [otevrene]);

  if (!uzivatel) return null;

  function klavesy(e: KeyboardEvent<HTMLDivElement>) {
    // okna jsou v portálu, ale React události z nich do tohoto prvku probublávají: reagujeme jen na otevřené menu
    if (!otevrene) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOtevrene(false);
      tlacitko.current?.focus();
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const polozky = [...(koren.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = polozky.indexOf(document.activeElement as HTMLElement);
    const dalsi = e.key === 'ArrowDown' ? (i + 1) % polozky.length : (i - 1 + polozky.length) % polozky.length;
    polozky[dalsi]?.focus();
  }

  const vybrat = (fn: () => void) => () => {
    setOtevrene(false);
    fn();
  };

  return (
    <div ref={koren} className="relative" onKeyDown={klavesy}>
      <Button
        ref={tlacitko}
        variant="ghost"
        className="max-md:min-w-11 max-md:px-0"
        icon={<UserRound className="h-4 w-4" />}
        onClick={() => setOtevrene((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={otevrene}
        title={`Přihlášen(a): ${uzivatel.jmeno}`}
      >
        <span className="max-w-[10rem] truncate max-md:sr-only md:max-[1099px]:max-w-[7rem]">{uzivatel.jmeno}</span>
        <ChevronDown className="h-4 w-4 text-text-muted max-[1099px]:hidden" aria-hidden />
      </Button>
      {otevrene ? (
        <div role="menu" aria-label="Uživatel" className="anim-pop absolute right-0 top-full z-50 mt-1 max-h-[calc(100dvh-6rem)] w-64 max-w-[calc(100vw-2rem)] overflow-y-auto rounded-lg border border-border bg-surface-1 p-1.5 shadow-float [overflow-wrap:anywhere]">
          <div className="border-b border-border px-3 pb-2 pt-1.5">
            <p className="font-medium">{uzivatel.jmeno}</p>
            <p className="text-sm text-text-muted">
              {ROLE_POPIS[uzivatel.role]}
              {uzivatel.oddeleni.length > 0 ? `, ${uzivatel.oddeleni.join(', ')}` : ''}
            </p>
          </div>
          <div className="pt-1.5">
            <Polozka icon={<KeyRound className="h-4 w-4" aria-hidden />} onClick={vybrat(() => setDialog('heslo'))}>Změnit heslo</Polozka>
            <Polozka icon={<Hash className="h-4 w-4" aria-hidden />} onClick={vybrat(() => setDialog('pin'))}>{uzivatel.ma_pin ? 'Změnit PIN' : 'Nastavit PIN'}</Polozka>
            <Polozka
              icon={<Lock className="h-4 w-4" aria-hidden />}
              onClick={vybrat(() => void ucet.zamknout().catch((e) => toast.show({ tone: 'danger', text: textChyby(e, 'Obrazovku se nepodařilo zamknout.') })))}
            >
              Zamknout obrazovku
            </Polozka>
            <Polozka icon={<LogOut className="h-4 w-4" aria-hidden />} onClick={vybrat(() => void ucet.odhlasit())}>Odhlásit</Polozka>
          </div>
        </div>
      ) : null}

      <Dialog open={dialog === 'heslo'} onClose={() => setDialog(null)} title="Změnit heslo" description="Po změně zůstanete přihlášeni." size="sm">
        <ZmenaHeslaForm
          onHotovo={() => {
            setDialog(null);
            toast.show({ tone: 'ok', text: 'Heslo je změněné.' });
          }}
        />
      </Dialog>
      <PinDialog open={dialog === 'pin'} onClose={() => setDialog(null)} />
    </div>
  );
}
