import { useState } from 'react';
import { ArrowLeft, ChevronDown } from 'lucide-react';
import { Link, useBeforeUnload, useBlocker, useNavigate, useParams } from 'react-router-dom';
import { FIELDS, fieldsFor, ZALOZKY, type FieldMeta } from '@shared/fields';
import type { Device, Settings } from '@shared/schema';
import { FieldControl } from '../../components/FieldControl';
import { useDeviceDraft } from '../../hooks/useDeviceDraft';
import { useLive } from '../../hooks/useLive';
import { Button, ConfirmDialog, TabPanel, Tabs } from '../../ui';
import { DiagnosticsPanel, ExportPanel, MemoryPanel } from './DevicePanels';
import { ConversationPanel } from './Rozhovory/ConversationPanel';

const tabs = [
  ...ZALOZKY.filter((z) => z.id !== 'dite'),
  { id: 'pamet', nazev: 'Paměť' },
  { id: 'rozhovory', nazev: 'Rozhovory' },
  { id: 'diagnostika', nazev: 'Diagnostika' },
  { id: 'export', nazev: 'Export' },
] as const;

const focusClass = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
const actionClass = `inline-flex min-h-touch items-center justify-center gap-2 rounded px-3 text-sm font-semibold ${focusClass}`;
const tabItems = tabs.map((tab) => ({ id: tab.id, label: tab.nazev }));

function Detail({ device, navsteva, settings, currentTab }: { device: Device; navsteva: string | null; settings: Settings; currentTab?: string }) {
  const draft = useDeviceDraft(device, navsteva);
  const navigate = useNavigate();
  const [notice, setNotice] = useState('');
  const tab = tabs.find((item) => item.id === currentTab) ?? tabs[0];
  const fields = ZALOZKY.find((item) => item.id === tab.id);
  const tabFields = fields ? fieldsFor(fields.id) : [];
  const advanced = tabFields.filter((field) => field.pokrocile);
  const firstInvalid = FIELDS.find((field) => draft.errors[field.klic]);
  const detailPath = `/zarizeni/${encodeURIComponent(device.id)}`;
  const blocker = useBlocker(({ nextLocation }) => Boolean(draft.count) &&
    nextLocation.pathname !== detailPath && !nextLocation.pathname.startsWith(`${detailPath}/`));

  useBeforeUnload((event) => {
    if (!draft.count) return;
    event.preventDefault();
    event.returnValue = '';
  });

  function renderField(field: FieldMeta) {
    return <FieldControl key={field.klic} meta={field} settings={settings} value={draft.value(field.klic)} error={draft.errors[field.klic]} showDefault onChange={(value) => { setNotice(''); draft.change(field, value); }} onBlur={() => draft.finishEditing(field)} />;
  }

  async function save() {
    setNotice('');
    if (await draft.save()) setNotice('Změny byly uloženy.');
  }

  return (
    <div className="mx-auto w-full max-w-5xl min-w-0 space-y-5">
      <div>
        <Link to="/" className={`${actionClass} -ms-3 text-text-muted hover:text-text`}><ArrowLeft size={18} aria-hidden="true" /> Přehled</Link>
        <h1 className="break-words text-3xl font-semibold">{device.nazev}</h1>
        <p className="mt-1 break-words text-sm text-text-muted">{[device.id, device.oddeleni, device.umisteni].filter(Boolean).join(' · ')}</p>
      </div>

      <Tabs
        tabs={tabItems}
        value={tab.id}
        ariaLabel="Detail zařízení"
        onChange={(id) => navigate(`${detailPath}/${id}`)}
        className="overflow-y-hidden py-1 sm:[&_[role=tablist]]:min-w-0 sm:[&_[role=tablist]]:flex-wrap"
      />

      {draft.conflicts.length > 0 && !draft.saving && (
        <div className="flex flex-wrap items-center gap-2 rounded border border-border bg-surface-2 px-4 py-3">
          <p role="alert">Některá pole se mezitím změnila ({draft.conflicts.map((f) => f.stitek).join(', ')}).</p>
          <Button onClick={draft.loadConflicts}>Načíst aktuální hodnoty</Button>
        </div>
      )}
      {notice && <p role="status" className="text-sm">{notice}</p>}

      <TabPanel id={tab.id} value={tab.id} className="min-w-0 rounded-lg border border-border bg-surface-1 p-4 sm:p-6">
        <h2 className="mb-4 text-xl font-semibold">{tab.nazev}</h2>
        {fields && (
          <form onSubmit={(event) => { event.preventDefault(); void save(); }}>
            <fieldset disabled={draft.saving} className="min-w-0">
              <legend className="sr-only">{tab.nazev}</legend>
              {tabFields.filter((field) => !field.pokrocile).map(renderField)}
              {advanced.length > 0 && (
                <details key={tab.id} className="group mt-3 rounded border border-border bg-surface-2">
                  <summary className={`flex min-h-touch cursor-pointer list-none items-center justify-between gap-2 rounded px-4 font-medium ${focusClass}`}>
                    Pokročilé <ChevronDown size={18} aria-hidden="true" className="group-open:rotate-180" />
                  </summary>
                  <div className="px-4">{advanced.map(renderField)}</div>
                </details>
              )}
            </fieldset>
          </form>
        )}
        {tab.id === 'pamet' && <MemoryPanel device={device} navsteva={navsteva} />}
        {tab.id === 'rozhovory' && <ConversationPanel id={device.id} />}
        {tab.id === 'diagnostika' && <DiagnosticsPanel key={device.mac} id={device.id} mac={device.mac} />}
        {tab.id === 'export' && <ExportPanel device={device} settings={settings} dirty={Boolean(draft.count)} />}
      </TabPanel>

      {draft.saveError && !draft.count && (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-danger-ink">{draft.saveError}</p>
          <Button onClick={draft.discard}>Zavřít upozornění</Button>
        </div>
      )}
      {draft.count > 0 && (
        <div className="sticky bottom-0 z-10 space-y-2 rounded-t-lg border border-border bg-surface-1 p-3 sm:rounded-lg">
          {draft.saveError && <p role="alert" className="text-sm text-danger-ink">{draft.saveError}</p>}
          {firstInvalid && (
            <p className="text-sm text-danger-ink">Zkontrolujte pole „{firstInvalid.stitek}“.{' '}
              {firstInvalid.zalozka !== tab.id && <Link className={`${actionClass} underline`} to={`${detailPath}/${firstInvalid.zalozka}`}>Přejít na pole</Link>}
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="status" className="font-semibold">Neuložené změny: {draft.count}</p>
            <div className="flex flex-wrap gap-2">
              <Button disabled={draft.saving} onClick={draft.discard}>Zahodit změny</Button>
              <Button variant="primary" disabled={draft.invalid || draft.conflicts.length > 0} loading={draft.saving} onClick={() => void save()}>{draft.saving ? 'Ukládám…' : 'Uložit'}</Button>
            </div>
          </div>
        </div>
      )}
      <ConfirmDialog open={blocker.state === 'blocked'} title="Opustit detail?" text="Máte neuložené změny. Pokud odejdete, změny se zahodí." confirmLabel="Odejít" busy={draft.saving} onCancel={() => blocker.reset?.()} onConfirm={() => blocker.proceed?.()} />
    </div>
  );
}

export default function DetailScreen() {
  const { id, tab } = useParams();
  const { snapshot, spojeni } = useLive();
  if (!snapshot) return <p role="status">{spojeni === 'odpojeno' ? 'Spojení se serverem není dostupné.' : 'Načítám zařízení…'}</p>;
  const device = snapshot.zarizeni.find((item) => item.id === id);
  if (!device) return <div><h1 className="text-2xl font-semibold">Zařízení nebylo nalezeno</h1><Link className={`${actionClass} mt-3 border border-border`} to="/">Zpět na přehled</Link></div>;
  const navsteva = snapshot.navstevy?.[device.id]?.id ?? null;
  return <Detail key={JSON.stringify([device.id, device.mac, device.oddeleni, navsteva])} device={device} navsteva={navsteva} settings={snapshot.nastaveni} currentTab={tab} />;
}
