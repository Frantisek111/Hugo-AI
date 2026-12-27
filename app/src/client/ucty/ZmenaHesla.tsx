import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { DLOUHE_HESLO, Heslo, prilisDlouheHeslo } from '@shared/ucty';
import { Button } from '../ui';
import { HesloPole, chybaHesla, useChybnePole } from './prvky';
import { textChyby, ucet } from './ucet';

/** Formulář změny hesla: stejný pro povinnou změnu po dočasném hesle i pro dobrovolnou z uživatelského menu. */
export function ZmenaHeslaForm({ onHotovo, potvrzeni = 'Změnit heslo', starePopisek = 'Současné heslo' }: { onHotovo?: () => void; potvrzeni?: string; starePopisek?: string }) {
  const [stare, setStare] = useState('');
  const [nove, setNove] = useState('');
  const [nove2, setNove2] = useState('');
  const [chyby, setChyby] = useState<{ stare?: string; nove?: string; nove2?: string; server?: string }>({});
  const [busy, setBusy] = useState(false);
  const { formular, zameritChybu, odmitnuti } = useChybnePole();

  function opravit(pole: keyof typeof chyby) {
    if (chyby[pole]) setChyby((c) => ({ ...c, [pole]: undefined }));
  }

  async function odeslat() {
    if (busy) return;
    const e: typeof chyby = {};
    const chybaStareho = chybaHesla(stare, 'Zadejte současné heslo.');
    if (chybaStareho) e.stare = chybaStareho;
    const v = Heslo.safeParse(nove);
    if (!v.success) e.nove = v.error.issues[0]?.message;
    else if (nove === stare) e.nove = 'Nové heslo musí být jiné než současné.';
    if (nove2 !== nove) e.nove2 = prilisDlouheHeslo(nove2) ? DLOUHE_HESLO : 'Hesla se neshodují.';
    setChyby(e);
    if (Object.keys(e).length > 0) {
      zameritChybu();
      return;
    }
    setBusy(true);
    setStare('');
    setNove('');
    setNove2('');
    try {
      await ucet.zmenitHeslo(stare, nove);
      onHotovo?.();
    } catch (err) {
      setChyby({ server: textChyby(err, 'Heslo se nepodařilo změnit. Zkuste to znovu.') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      ref={formular}
      className="flex flex-col gap-4"
      onSubmit={(ev) => {
        ev.preventDefault();
        void odeslat();
      }}
    >
      <HesloPole odmitnuti={odmitnuti} disabled={busy} label={starePopisek} value={stare} error={chyby.stare}
        onChange={(v) => { setStare(v); opravit('stare'); }} autoComplete="current-password" autoFocus />
      <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Nové heslo" help="Aspoň 8 znaků." value={nove} error={chyby.nove}
        onChange={(v) => { setNove(v); opravit('nove'); }} autoComplete="new-password" />
      <HesloPole odmitnuti={odmitnuti} disabled={busy} label="Nové heslo znovu" value={nove2} error={chyby.nove2}
        onChange={(v) => { setNove2(v); opravit('nove2'); }} autoComplete="new-password" />
      {chyby.server ? <p role="alert" className="font-medium text-danger-ink">{chyby.server}</p> : null}
      <div>
        <Button type="submit" variant="primary" size="lg" loading={busy} icon={<KeyRound className="h-4 w-4" />}>{potvrzeni}</Button>
      </div>
    </form>
  );
}
