import { useEffect, useState } from 'react';
import { cz } from '@shared/fields';
import { FIRMWARE_KEYS, type Device, type Settings } from '@shared/schema';
import { api, ApiChyba } from '../../api';
import { Button, ConfirmDialog, useToast } from '../../ui';

const actionClass = 'inline-flex min-h-touch items-center justify-center rounded border border-border bg-surface-1 px-3 text-sm font-semibold hover:bg-surface-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';
const arduinoHint = 'Zavři Arduino IDE, pak sketch otevři znovu a dej Upload.';

function errorMessage(error: unknown, fallback: string) {
  return error instanceof ApiChyba ? error.message : fallback;
}

function formatTime(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Neznámý čas' : date.toLocaleString('cs-CZ');
}

function useResource<T>(id: string, read: (id: string) => Promise<T>, revision = '') {
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ revision: string; retry: number; data?: T; error?: string }>();
  useEffect(() => {
    let active = true;
    void read(id).then(
      (data) => { if (active) setResult({ revision, retry, data }); },
      (error: unknown) => { if (active) setResult({ revision, retry, error: errorMessage(error, 'Data se nepodařilo načíst.') }); },
    );
    return () => { active = false; };
  }, [id, read, retry, revision]);
  const current = result?.revision === revision && result.retry === retry ? result : undefined;
  return { ...current, retry: () => setRetry((value) => value + 1) };
}

function LoadStatus({ error, retry }: { error?: string; retry: () => void }) {
  if (!error) return <p role="status" className="text-text-muted">Načítám…</p>;
  return <div className="space-y-3"><p role="alert" className="text-danger-ink">{error}</p><Button onClick={retry}>Zkusit znovu</Button></div>;
}

export function MemoryPanel({ device }: { device: Device }) {
  const [saved, setSaved] = useState<{ before: string[]; after: string[] }>();
  const [confirmation, setConfirmation] = useState<{ facts: string[]; index?: number }>();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const facts = saved?.before === device.pamet ? saved.after : device.pamet;

  async function remove() {
    if (!confirmation || pending) return;
    const { index } = confirmation;
    if (JSON.stringify(confirmation.facts) !== JSON.stringify(facts)) {
      setConfirmation(undefined);
      setError('Paměť se mezitím změnila. Zkontrolujte údaje a zkuste to znovu.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const updated = index === undefined ? await api.smazatPamet(device.id) : await api.smazatFakt(device.id, index);
      setSaved({ before: device.pamet, after: updated.pamet });
    } catch (cause) {
      setError(errorMessage(cause, 'Údaje se nepodařilo smazat.'));
    } finally {
      setPending(false);
      setConfirmation(undefined);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-text-muted">Data jsou uložena jen v tomto počítači a po návštěvě je smažte.</p>
      {error && <p role="alert" className="text-danger-ink">{error}</p>}
      {facts.length ? (
        <>
          <ul className="divide-y divide-border">
            {facts.map((fact, index) => (
              <li key={index} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="min-w-0 break-words">{fact}</span>
                <Button aria-label={`Smazat údaj ${index + 1}`} disabled={pending} onClick={() => setConfirmation({ facts, index })}>Smazat</Button>
              </li>
            ))}
          </ul>
          <Button disabled={pending} onClick={() => setConfirmation({ facts })}>Smazat paměť</Button>
        </>
      ) : <p role="status">Medvídek zatím nemá žádné zapamatované údaje.</p>}
      <ConfirmDialog open={Boolean(confirmation)} title={confirmation?.index === undefined ? 'Smazat paměť?' : 'Smazat údaj?'} text={confirmation?.index === undefined ? 'Smažou se všechny údaje, které si medvídek zapamatoval.' : 'Vybraný údaj se smaže z paměti medvídka.'} confirmLabel="Smazat" danger busy={pending} onConfirm={() => void remove()} onCancel={() => { if (!pending) setConfirmation(undefined); }} />
    </div>
  );
}

export function DiagnosticsPanel({ id }: { id: string }) {
  const { data, error, retry } = useResource(id, api.diagnostika);
  return (
    <div className="space-y-4">
      {data ? (
        <>
          <dl className="divide-y divide-border">
            {[
              ['Spojení', data.pripojeno ? 'Připojen' : 'Offline'],
              ['Naposledy viděn', data.posledni_kontakt ? formatTime(data.posledni_kontakt) : '—'],
              ['Verze firmwaru', data.firmware_verze ?? '—'],
              ['Průměrná odezva', data.prumerna_odezva_ms == null ? '—' : `${cz(data.prumerna_odezva_ms)} ms`],
              ['Rozhovory dnes', cz(data.rozhovoru_dnes)],
              ['Signál Wi-Fi', data.wifi_signal_dbm == null ? '—' : `${cz(data.wifi_signal_dbm)} dBm`],
              ['Volná paměť', data.ram_kb == null ? '—' : `${cz(data.ram_kb)} kB`],
              ['Poslední restart', data.posledni_restart ? formatTime(data.posledni_restart) : '—'],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-3"><dt className="text-text-muted">{label}</dt><dd className="font-medium tabular-nums">{value}</dd></div>
            ))}
          </dl>
          <h3 className="font-semibold">Poslední chyby</h3>
          {data.posledni_chyby.length ? <ul className="space-y-2">{data.posledni_chyby.map((entry, index) => <li key={index}><time dateTime={entry.cas} className="me-2 text-sm text-text-muted">{formatTime(entry.cas)}</time>{entry.zprava}</li>)}</ul> : <p className="text-text-muted">Žádné zaznamenané chyby.</p>}
        </>
      ) : <LoadStatus error={error} retry={retry} />}
    </div>
  );
}

export function ExportPanel({ device, settings, dirty }: { device: Device; settings: Settings; dirty: boolean }) {
  const revision = JSON.stringify([device.wifi_profil, settings.wifi_profily, settings.brana, settings.firmware_slozka, ...FIRMWARE_KEYS.map((key) => device[key])]);
  const { data, error, retry } = useResource(device.id, api.exportNahled, revision);
  const toast = useToast();
  const [writing, setWriting] = useState(false);
  const [confirmation, setConfirmation] = useState<{ path: string; revision: string }>();
  const [actionError, setActionError] = useState('');

  async function copy() {
    if (!data) return;
    setActionError('');
    try {
      await navigator.clipboard.writeText(data.nahled);
      toast.show({ tone: 'ok', text: 'Maskovaný náhled je ve schránce.' });
    } catch {
      setActionError('Náhled se nepodařilo zkopírovat. Označte text a zkopírujte ho ručně.');
    }
  }

  async function write() {
    if (!confirmation || writing) return;
    if (!data?.cilExistuje || confirmation.path !== data.cilovaCesta || confirmation.revision !== revision) {
      setConfirmation(undefined);
      setActionError('Náhled se mezitím změnil. Zkontrolujte ho a zkuste to znovu.');
      return;
    }
    setWriting(true);
    setActionError('');
    try {
      const result = await api.zapsatFirmware(device.id);
      const backup = result.zaloha ? ` Záloha je v ${result.zaloha}.` : '';
      toast.show({ tone: 'ok', text: `Soubor byl zapsán.${backup} ${arduinoHint}`, durationMs: 10000 });
    } catch (cause) {
      setActionError(errorMessage(cause, 'Soubor se nepodařilo zapsat.'));
    } finally {
      setWriting(false);
      setConfirmation(undefined);
    }
  }

  return (
    <div className="space-y-4">
      {!data ? <LoadStatus error={error} retry={retry} /> : <>
      <p className="text-sm text-text-muted">Náhled a kopie do schránky zobrazují tajné hodnoty maskovaně. Stažený soubor obsahuje skutečné klíče a hesla.</p>
      {dirty && <p role="status">Export používá naposledy uložené nastavení.</p>}
      {data.chybejiciTajne.length > 0 && <div><h3 className="text-sm font-semibold">Chybějící tajné hodnoty</h3><ul className="list-disc break-all ps-5 font-mono text-sm">{data.chybejiciTajne.map((name) => <li key={name}>{name}</li>)}</ul></div>}
      <pre tabIndex={0} aria-label="Maskovaný náhled config.h" className="max-h-96 overflow-auto rounded border border-border bg-surface-2 p-4 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">{data.nahled}</pre>
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => void copy()}>Zkopírovat</Button>
        <a href={api.configHUrl(device.id)} download className={actionClass}>Stáhnout config.h</a>
        <Button disabled={!data.cilExistuje || writing} onClick={() => setConfirmation({ path: data.cilovaCesta, revision })}>Zapsat do firmware</Button>
      </div>
      {!data.cilExistuje && <p className="text-sm text-text-muted">Složka firmwaru nebyla nalezena. Cestu můžete upravit v Nastavení.</p>}
      <p className="text-sm text-text-muted">{arduinoHint}</p>
      </>}
      {actionError && <p role="alert" className="text-danger-ink">{actionError}</p>}
      <ConfirmDialog open={Boolean(confirmation)} title="Zapsat config.h do firmwaru?" text={`Cílový soubor: ${confirmation?.path ?? ''}`} confirmLabel="Zapsat do firmware" busy={writing} onConfirm={() => void write()} onCancel={() => { if (!writing) setConfirmation(undefined); }} />
    </div>
  );
}
