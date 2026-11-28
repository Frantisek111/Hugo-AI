import { useState } from 'react';
import { Settings } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useDraft } from '../hooks/useDraft';
import { Field, NumberInput, Switch, TextInput, useToast } from '../ui';
import { SettingsSection } from './SettingsSection';

type Cast = { upozorneni: Settings['upozorneni']; brana: Settings['brana'] };

/** Upozornění a soukromí, brána pro medvídky. Klíče (token, téma ntfy) jsou výše v Klíčích a heslech. */
export function AlertsSettings({ settings }: { settings: Settings }) {
  const toast = useToast();
  const zdroj: Cast = { upozorneni: settings.upozorneni, brana: settings.brana };
  const { draft, setDraft, dirty, reset, markSaved } = useDraft<Cast>(zdroj);
  const [saving, setSaving] = useState(false);
  const [serverChyba, setServerChyba] = useState<string | null>(null);

  const u = draft.upozorneni;
  const b = draft.brana;
  const patchU = (p: Partial<Cast['upozorneni']>) => setDraft((d) => ({ ...d, upozorneni: { ...d.upozorneni, ...p } }));
  const patchB = (p: Partial<Cast['brana']>) => setDraft((d) => ({ ...d, brana: { ...d.brana, ...p } }));

  // Kontrola stejným schématem jako na serveru; jen pole, která patří této sekci
  const chyby: Record<string, string> = {};
  const kontrola = Settings.shape.upozorneni.safeParse(u);
  if (!kontrola.success) {
    for (const i of kontrola.error.issues) chyby[String(i.path[0])] = i.code === 'invalid_type' ? 'Zadejte číslo.' : i.message;
  }
  const kontrolaBrany = Settings.shape.brana.safeParse(b);
  if (!kontrolaBrany.success) {
    for (const i of kontrolaBrany.error.issues) chyby[`brana.${String(i.path[0])}`] = i.code === 'invalid_type' ? 'Zadejte číslo.' : i.message;
  }
  const appUrl = b.app_url.trim();
  if (appUrl && !/^https?:\/\/[^\s/]+(:\d+)?\/?$/.test(appUrl)) chyby['brana.app_url'] = 'Zadejte adresu ve tvaru http://192.168.1.50:3001.';
  const maChyby = Object.keys(chyby).length > 0;

  async function ulozit() {
    if (maChyby) return;
    setSaving(true);
    setServerChyba(null);
    try {
      await api.ulozitNastaveni({ upozorneni: kontrola.success ? kontrola.data : u, brana: { ...b, app_url: appUrl } });
      toast.show({ tone: 'ok', text: 'Nastavení upozornění je uložené.' });
      markSaved();
    } catch (e) {
      setServerChyba(e instanceof ApiChyba ? e.message : 'Nastavení se nepodařilo uložit.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="s-upozorneni"
      title="Upozornění a soukromí"
      description="Jak aplikace upozorní personál, když dítě řekne něco důležitého, a jak dlouho se rozhovory uchovávají. Téma ntfy najdete v Klíčích a heslech."
      dirty={dirty}
      saving={saving}
      error={serverChyba ?? (dirty && maChyby ? 'Opravte zvýrazněná pole, jinak nejde uložit.' : null)}
      onReset={() => {
        reset();
        setServerChyba(null);
      }}
      onSave={() => void ulozit()}
    >
      <p className="rounded border border-border bg-surface-2 px-3 py-2">
        Zvuk přivolání sestry nejde vypnout ani ztlumit: hraje, dokud někdo neklikne „Jdu tam“. Poznámky bez přivolání jsou tiché.
      </p>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label="Uchovat rozhovory" help="Po kolika hodinách se smažou přepisy a souhrny. Nevyřízená naléhavá upozornění a ta s volbou „Ponechat pro hlášení“ se nemažou nikdy." error={chyby.retence_hodin}>
          <NumberInput value={u.retence_hodin} onChange={(v) => patchU({ retence_hodin: v ?? Number.NaN })} min={1} max={720} unit="hodin" />
        </Field>
        <Field label="Eskalace po" help="Za jak dlouho bez „Jdu tam“ se přivolání zčervená, zesílí zvuk, ukáže se správci a všem oddělením a odešle se push." error={chyby.eskalace_s}>
          <NumberInput value={u.eskalace_s} onChange={(v) => patchU({ eskalace_s: v ?? Number.NaN })} min={30} max={1800} step={10} unit="s" />
        </Field>
      </div>

      <div className="flex flex-col gap-4 border-t border-border pt-5">
        <Switch checked={u.ntfy_zapnuto} onChange={(v) => patchU({ ntfy_zapnuto: v })}>
          Posílat upozornění na telefon (ntfy)
        </Switch>
        <p className="-mt-2 max-w-2xl text-sm text-text-muted">Zpráva na telefon obsahuje jen medvídka, místnost a úroveň, nikdy slova ani jméno dítěte. Téma kanálu je tajné a zadává se výše.</p>
        <Field label="Server ntfy" help="Výchozí je veřejný server ntfy.sh. Můžete zadat i vlastní." error={chyby.ntfy_server}>
          <TextInput value={u.ntfy_server} onChange={(e) => patchU({ ntfy_server: e.target.value })} spellCheck={false} inputMode="url" />
        </Field>
      </div>

      <div className="flex flex-col gap-4 border-t border-border pt-5">
        <div>
          <h3 className="text-lg">Brána pro medvídky</h3>
          <p className="max-w-2xl text-sm text-text-muted">Medvídci tento počítač najdou sami (vysílání UDP na portu 47800), není nic co zadávat. Port a adresa se hodí jen tehdy, když automatické hledání v síti nefunguje.</p>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field label="Port" help="Výchozí 3001." error={chyby['brana.port']}>
            <NumberInput value={b.port} onChange={(v) => patchB({ port: v ?? Number.NaN })} min={1024} max={65535} steppers={false} />
          </Field>
          <Field label="Pevná adresa pro medvídky (APP_URL)" help="Nepovinné. IP adresa tohoto počítače a port; zapíše se do config.h a přebije automatické hledání." error={chyby['brana.app_url']}>
            <TextInput value={b.app_url} onChange={(e) => patchB({ app_url: e.target.value })} placeholder="http://192.168.1.50:3001" spellCheck={false} inputMode="url" />
          </Field>
        </div>
      </div>
    </SettingsSection>
  );
}
