import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import type { Role } from '@shared/udalosti';
import { api, ApiChyba, relace } from '../api';
import { useLive } from '../hooks/useLive';
import { Button } from './Button';
import { Card } from './Card';
import { Field } from './Field';
import { TextInput } from './TextInput';

const JMENO_KEY = 'hugo-jmeno';

export function ulozeneJmeno(): string {
  try {
    return localStorage.getItem(JMENO_KEY) ?? '';
  } catch {
    return '';
  }
}

export function zapamatovatJmeno(jmeno: string): void {
  try {
    localStorage.setItem(JMENO_KEY, jmeno);
  } catch {
    /* soukromé okno: jméno se jen nezapamatuje */
  }
}

export interface PinFormProps {
  /** volá se po úspěšném přihlášení */
  onHotovo: () => void;
  /** text tlačítka (výchozí „Přihlásit“) */
  potvrzeni?: string;
  /** role, o kterou žádáme; technika ověřuje TECH_PIN */
  role?: Role;
}

/** Jméno a PIN personálu. Bez nastaveného PINu v .env se PIN nevyžaduje, stačí jméno. */
export function PinForm({ onHotovo, potvrzeni = 'Přihlásit', role = 'sestra' }: PinFormProps) {
  const { snapshot } = useLive();
  const pinPotreba = role === 'technik' ? (snapshot?.techPinNastaven ?? true) : (snapshot?.pinNastaven ?? true);
  const [jmeno, setJmeno] = useState(ulozeneJmeno);
  const [pin, setPin] = useState('');
  const [chyba, setChyba] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);

  async function odeslat() {
    if (!jmeno.trim()) {
      setChyba('Zadejte své jméno, ať je vidět, kdo údaje čte.');
      return;
    }
    setBusy(true);
    setChyba(undefined);
    try {
      await api.prihlasit(jmeno.trim(), pin, role);
      zapamatovatJmeno(jmeno.trim());
      onHotovo();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Přihlášení se nepodařilo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        void odeslat();
      }}
    >
      <Field label="Vaše jméno" help="Zapíše se do historie, kdo údaje o dětech zobrazil.">
        <TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} autoComplete="name" maxLength={60} autoFocus={!jmeno} />
      </Field>
      {pinPotreba ? (
        <Field label={role === 'technik' ? 'PIN technika' : 'PIN personálu'} help={role === 'technik' ? 'Odemkne Wi-Fi, klíče, párování a firmware.' : 'Chrání údaje o dětech před cizími lidmi u obrazovky.'} error={chyba}>
          <TextInput type="password" inputMode="numeric" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} autoFocus={Boolean(jmeno)} />
        </Field>
      ) : chyba ? (
        <p role="alert" className="font-semibold text-danger-ink">{chyba}</p>
      ) : null}
      <div>
        <Button type="submit" variant="primary" size="lg" loading={busy} icon={<LockKeyhole className="h-4 w-4" />}>{potvrzeni}</Button>
      </div>
    </form>
  );
}

interface GateCtx {
  /** zavolejte, když server odpoví 401: relace vypršela, objeví se znovu PIN */
  vyprsela: () => void;
}
const Ctx = createContext<GateCtx>({ vyprsela: () => undefined });
export const usePinGate = () => useContext(Ctx);

/** Obalí obrazovku, která smí vidět jen personál (Upozornění, Dnes, Rozhovory). */
export function PinGate({ children, titulek = 'Údaje jen pro zdravotnický personál' }: { children: ReactNode; titulek?: string }) {
  const [, setVerze] = useState(0);
  const prihlasen = relace.get() != null;
  const api_ = useMemo<GateCtx>(
    () => ({
      vyprsela: () => {
        relace.set(null);
        setVerze((v) => v + 1);
      },
    }),
    [],
  );

  if (!prihlasen) {
    return (
      <Card padding="lg" className="mx-auto mt-6 flex w-full max-w-md flex-col gap-5">
        <div>
          <h2 className="text-xl">{titulek}</h2>
          <p className="mt-1 text-text-muted">Obsahuje slova dětí a důležité okamžiky. Každé zobrazení se zapisuje do historie.</p>
        </div>
        <PinForm onHotovo={() => setVerze((v) => v + 1)} />
      </Card>
    );
  }
  return <Ctx.Provider value={api_}>{children}</Ctx.Provider>;
}
