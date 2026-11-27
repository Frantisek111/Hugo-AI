/** DOČASNÁ brána: nahradí ji sdílený PinGate z ui/ (task #8). Jméno + PIN → api.prihlasit. */
import { useState, type FormEvent } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api, ApiChyba } from '../../api';
import { useLive } from '../../hooks/useLive';
import { Button, Card, Field, TextInput } from '../../ui';

export function PinBrana({ onPrihlaseno }: { onPrihlaseno: () => void }) {
  const { snapshot } = useLive();
  // dokud nevíme, PIN pole ukazujeme
  const chcePin = snapshot?.pinNastaven ?? true;
  const [jmeno, setJmeno] = useState('');
  const [pin, setPin] = useState('');
  const [chyba, setChyba] = useState<string | null>(null);
  const [odesilam, setOdesilam] = useState(false);

  async function odeslat(e: FormEvent) {
    e.preventDefault();
    if (!jmeno.trim()) return setChyba('Napište své jméno.');
    if (chcePin && !pin) return setChyba('Zadejte PIN personálu.');
    setOdesilam(true);
    setChyba(null);
    try {
      await api.prihlasit(jmeno.trim(), pin);
      onPrihlaseno();
    } catch (err) {
      setChyba(err instanceof ApiChyba ? err.message : 'Přihlášení se nepovedlo. Zkuste to znovu.');
      setPin('');
      setOdesilam(false);
    }
  }

  return (
    <Card as="section" aria-labelledby="pin-nadpis" padding="lg" className="mx-auto w-full max-w-md">
      <LockKeyhole className="h-6 w-6 text-text-muted" aria-hidden />
      <h2 id="pin-nadpis" className="mt-3 text-2xl">Přihlášení personálu</h2>
      <p className="mt-1 text-text-muted">
        {chcePin
          ? 'Souhrny obsahují to, co řekly děti. Zadejte své jméno a PIN personálu.'
          : 'Souhrny obsahují to, co řekly děti. Zadejte své jméno, uloží se k záznamu o nahlížení.'}
      </p>
      <form onSubmit={odeslat} noValidate className="mt-5 flex flex-col gap-4">
        <Field label="Vaše jméno">
          <TextInput value={jmeno} onChange={(e) => setJmeno(e.target.value)} autoComplete="off" maxLength={60} />
        </Field>
        {chcePin ? (
          <Field label="PIN personálu">
            <TextInput type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} autoComplete="off" />
          </Field>
        ) : null}
        {chyba ? <p role="alert" className="font-semibold text-danger-ink">{chyba}</p> : null}
        <Button type="submit" variant="primary" size="lg" loading={odesilam}>
          Odemknout
        </Button>
      </form>
    </Card>
  );
}
