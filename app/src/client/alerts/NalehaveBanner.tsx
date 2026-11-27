import { useState } from 'react';
import { BellRing, Check, VolumeX, X } from 'lucide-react';
import type { Upozorneni } from '@shared/udalosti';
import { ulozeneJmeno } from '../ui/PinGate';
import { Button, TextInput, cn } from '../ui';
import { jenCas, relativniCas } from '../lib/format';
import { popisNeboNahrada, useAlerts } from './AlertsProvider';

function Nalehave({ u }: { u: Upozorneni }) {
  const { prevzit } = useAlerts();
  const [jmeno, setJmeno] = useState(ulozeneJmeno);
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState(false);

  async function potvrdit() {
    if (!jmeno.trim()) {
      setChyba(true);
      return;
    }
    setChyba(false);
    setBusy(true);
    await prevzit(u, jmeno.trim());
    setBusy(false);
  }

  return (
    <div
      role="alert"
      className={cn(
        'alert-banner bg-danger text-danger-fg',
        u.eskalovano && 'alert-eskalace',
      )}
    >
      <div className="mx-auto flex max-w-page flex-wrap items-start gap-x-6 gap-y-4 px-4 py-4 sm:px-6">
        <span aria-hidden className="mt-1 hidden sm:inline-flex"><BellRing className="h-7 w-7" /></span>
        <div className="min-w-0 flex-1 basis-80">
          <p className="font-display text-xl font-semibold">
            {u.eskalovano ? 'Naléhavé upozornění stále čeká na převzetí' : 'Naléhavé upozornění'}
          </p>
          <p className="mt-0.5 text-lg font-semibold">
            {u.nazev_zarizeni}
            {u.umisteni ? `, ${u.umisteni}` : ''}
          </p>
          <p className="mt-0.5 text-sm opacity-95">
            {jenCas(u.cas)} ({relativniCas(u.cas)}). {popisNeboNahrada(u)}
          </p>
          {u.citace ? (
            <blockquote className="mt-2 border-l-4 border-danger-fg/70 pl-3 text-lg">„{u.citace}“</blockquote>
          ) : null}
        </div>
        <form
          className="flex w-full flex-col gap-2 sm:w-72"
          onSubmit={(e) => {
            e.preventDefault();
            void potvrdit();
          }}
        >
          <label htmlFor={`jmeno-${u.id}`} className="text-sm font-semibold">Vaše jméno, převzetí podepíše</label>
          <TextInput
            id={`jmeno-${u.id}`}
            value={jmeno}
            onChange={(e) => setJmeno(e.target.value)}
            invalid={chyba}
            aria-describedby={chyba ? `jmeno-chyba-${u.id}` : undefined}
            maxLength={60}
            autoComplete="name"
            className="border-danger-fg bg-surface-1 text-text"
          />
          {chyba ? <p id={`jmeno-chyba-${u.id}`} role="alert" className="text-sm font-semibold">Zadejte své jméno.</p> : null}
          <Button type="submit" size="lg" loading={busy} icon={<Check className="h-5 w-5" />} className="border-danger-fg bg-surface-1 text-danger-ink hover:bg-surface-2">
            Převzato
          </Button>
        </form>
      </div>
    </div>
  );
}

/** Pruh přes celou šířku na každé obrazovce: červený u nepřevzatých, klidný zelený po převzetí. */
export function NalehaveBanner() {
  const { nalehave, prevzata, skryt, zvuk } = useAlerts();
  if (nalehave.length === 0 && prevzata.length === 0) return null;

  return (
    <div className="sticky top-0 z-40">
      {nalehave.map((u) => (
        <Nalehave key={u.id} u={u} />
      ))}
      {nalehave.length > 0 && zvuk === 'zablokovano' ? (
        <div className="flex items-center gap-3 bg-surface-1 px-4 py-2 text-sm text-text-muted sm:px-6" role="status">
          <VolumeX className="h-4 w-4 shrink-0" aria-hidden />
          Zvuk upozornění je zatím ztlumený. Klikněte kamkoli do stránky a zapne se.
        </div>
      ) : null}
      {prevzata.map((u) => (
        <div key={u.id} role="status" className="border-b border-ok/30 bg-ok/15 text-ok-ink">
          <div className="mx-auto flex max-w-page items-center gap-3 px-4 py-2 sm:px-6">
            <Check className="h-5 w-5 shrink-0" aria-hidden />
            <p className="min-w-0 flex-1">
              Upozornění z {u.nazev_zarizeni}
              {u.umisteni ? `, ${u.umisteni}` : ''} převzal(a) <strong>{u.prevzal}</strong>
              {u.prevzato_cas ? ` v ${jenCas(u.prevzato_cas)}` : ''}.
            </p>
            <button
              type="button"
              aria-label="Skrýt potvrzení"
              onClick={() => skryt(u.id)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded hover:bg-ok/15"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
