import { useState } from 'react';
import { Settings } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useDraft } from '../hooks/useDraft';
import { Field, NumberInput, Switch, TextInput, useToast } from '../ui';
import { chybaPole, platnaAdresaBrany } from '../ui/overeni';
import { SettingsSection } from './SettingsSection';

type Rozpracovane<T> = { [K in keyof T]: T[K] extends number ? number | null : T[K] };
type Cast = { upozorneni: Rozpracovane<Settings['upozorneni']>; brana: Rozpracovane<Settings['brana']> };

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
    for (const i of kontrola.error.issues) chyby[String(i.path[0])] = chybaPole(i);
  }
  const kontrolaBrany = Settings.shape.brana.safeParse(b);
  if (!kontrolaBrany.success) {
    for (const i of kontrolaBrany.error.issues) chyby[`brana.${String(i.path[0])}`] = chybaPole(i);
  }
  const appUrl = b.app_url.trim();
  if (appUrl && !platnaAdresaBrany(appUrl)) chyby['brana.app_url'] = 'Zadejte adresu ve tvaru http://192.168.1.50:3001.';
  const maChyby = Object.keys(chyby).length > 0;

  async function ulozit() {
    if (maChyby || !kontrola.success || !kontrolaBrany.success || saving) return;
    setSaving(true);
    setServerChyba(null);
    try {
      await api.ulozitNastaveni({ upozorneni: kontrola.data, brana: { ...kontrolaBrany.data, app_url: appUrl } });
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
      invalid={maChyby}
      error={serverChyba ?? (dirty && maChyby ? 'Před uložením opravte označená pole.' : null)}
      onReset={() => {
        reset();
        setServerChyba(null);
      }}
      onSave={() => void ulozit()}
    >
      <p className="rounded border border-border bg-surface-2 px-3 py-2">
        Přivolání sestry zní, dokud někdo nezvolí „Jdu tam“. V aplikaci ho nelze ztlumit ani vypnout. Poznámky bez přivolání jsou tiché.
      </p>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label="Doba uchování rozhovorů" help="Po 1 až 720 hodinách se smažou přepisy a souhrny. Nevyřízená naléhavá upozornění a upozornění ponechaná pro hlášení zůstanou uložená." error={chyby.retence_hodin}>
          <NumberInput value={u.retence_hodin} onChange={(v) => patchU({ retence_hodin: v })} min={1} max={720} unit="h" />
        </Field>
        <Field label="Čas do zesílení přivolání" help="Pokud nikdo nezvolí „Jdu tam“, po 30 až 1 800 sekundách zvuk zesílí. Přivolání se červeně zobrazí i správci a všem oddělením." error={chyby.eskalace_s}>
          <NumberInput value={u.eskalace_s} onChange={(v) => patchU({ eskalace_s: v })} min={30} max={1800} step={10} unit="s" />
        </Field>
      </div>

      <div className="flex flex-col gap-4 border-t border-border pt-5">
        <Switch checked={u.ntfy_zapnuto} onChange={(v) => patchU({ ntfy_zapnuto: v })}>
          Posílat upozornění na telefon (ntfy)
        </Switch>
        <p className="-mt-2 max-w-2xl text-sm text-text-muted">Zpráva na telefon obsahuje jen medvídka, místnost a úroveň, nikdy slova ani jméno dítěte. Téma kanálu je tajné a zadává se výše.</p>
        <Field label="Server ntfy" help="Před zapnutím ověřte, který server vaše pracoviště povoluje. Server ntfy.sh je veřejný." error={chyby.ntfy_server}>
          <TextInput value={u.ntfy_server} onChange={(e) => patchU({ ntfy_server: e.target.value })} spellCheck={false} inputMode="url" />
        </Field>
      </div>

      <div className="flex flex-col gap-4 border-t border-border pt-5">
        <div>
          <h3 className="text-lg">Brána pro medvídky</h3>
          <p className="max-w-2xl text-sm text-text-muted">Medvídci vyhledávají HUGO Centrum v síti automaticky. Pevnou adresu zadejte jen v případě, že automatické hledání nefunguje.</p>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-end">
          <Field label="Port" help="Výchozí je 3001. Změna se projeví po restartu Centra." error={chyby['brana.port']}>
            <NumberInput value={b.port} onChange={(v) => patchB({ port: v })} min={1024} max={65535} steppers={false} />
          </Field>
          <Field label="Pevná adresa pro medvídky (APP_URL)" help="Adresa Centra včetně portu. Uloží se do souboru config.h a nahradí automatické hledání." error={chyby['brana.app_url']}>
            <TextInput value={b.app_url} onChange={(e) => patchB({ app_url: e.target.value })} placeholder="http://192.168.1.50:3001" spellCheck={false} inputMode="url" />
          </Field>
        </div>
      </div>
    </SettingsSection>
  );
}
