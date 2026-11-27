import { useState } from 'react';
import { BellRing } from 'lucide-react';
import { Settings } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { povoleniOznameni, pozadatOPovoleni, ukazOznameni, type PovoleniOznameni } from '../alerts/oznameni';
import { useDraft } from '../hooks/useDraft';
import { Badge, Button, Field, NumberInput, Switch, TextInput, useToast } from '../ui';
import { SettingsSection } from './SettingsSection';

type Cast = { upozorneni: Settings['upozorneni']; brana: Settings['brana'] };

const POPIS_POVOLENI: Record<PovoleniOznameni, { text: string; tone: 'ok' | 'warn' | 'neutral' | 'danger' }> = {
  granted: { text: 'Povoleno', tone: 'ok' },
  denied: { text: 'Zakázáno v prohlížeči', tone: 'danger' },
  default: { text: 'Zatím nepovoleno', tone: 'warn' },
  nepodporovano: { text: 'Prohlížeč oznámení nepodporuje', tone: 'neutral' },
};

/** Upozornění a soukromí, brána pro medvídky. Klíče (PIN, token, téma ntfy) jsou výše v Klíčích a heslech. */
export function AlertsSettings({ settings }: { settings: Settings }) {
  const toast = useToast();
  const zdroj: Cast = { upozorneni: settings.upozorneni, brana: settings.brana };
  const { draft, setDraft, dirty, reset, markSaved } = useDraft<Cast>(zdroj);
  const [saving, setSaving] = useState(false);
  const [serverChyba, setServerChyba] = useState<string | null>(null);
  const [povoleni, setPovoleni] = useState<PovoleniOznameni>(povoleniOznameni());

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

  async function povolit() {
    const v = await pozadatOPovoleni();
    setPovoleni(v);
    if (v === 'granted') {
      toast.show({ tone: 'ok', text: 'Oznámení v prohlížeči jsou povolená.' });
    } else if (v === 'denied') {
      toast.show({ tone: 'warn', text: 'Prohlížeč oznámení zakázal. Povolíte je ikonou zámku vedle adresy.', durationMs: 9000 });
    }
  }

  const popis = POPIS_POVOLENI[povoleni];

  return (
    <SettingsSection
      id="s-upozorneni"
      title="Upozornění a soukromí"
      description="Jak aplikace upozorní personál, když dítě řekne něco důležitého, a jak dlouho se rozhovory uchovávají. PIN personálu, token medvídků a téma ntfy najdete výše v Klíčích a heslech."
      dirty={dirty}
      saving={saving}
      error={serverChyba ?? (dirty && maChyby ? 'Opravte zvýrazněná pole, jinak nejde uložit.' : null)}
      onReset={() => {
        reset();
        setServerChyba(null);
      }}
      onSave={() => void ulozit()}
    >
      <div className="flex flex-col gap-1 rounded bg-surface-2 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold">Oznámení v prohlížeči</p>
            <p className="text-sm text-text-muted">Při naléhavém upozornění se ozve i okno systému. Obsahuje jen medvídka a místnost, ne slova dítěte.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Badge tone={popis.tone}>{popis.text}</Badge>
            {povoleni === 'default' ? <Button icon={<BellRing className="h-4 w-4" />} onClick={() => void povolit()}>Povolit oznámení</Button> : null}
            {povoleni === 'granted' ? (
              <Button
                onClick={() =>
                  ukazOznameni({ id: 'zkouska', zarizeni: '', nazev_zarizeni: 'Zkouška', umisteni: 'Oznámení funguje', cas: new Date().toISOString(), uroven: 'info', popis: '', citace: '', zdroj: 'medvidek', stav: 'nove', eskalovano: false, ponechat: false })
                }
              >
                Vyzkoušet
              </Button>
            ) : null}
          </div>
        </div>
      </div>

      <Switch checked={u.zvuk} onChange={(v) => patchU({ zvuk: v })}>
        Přehrávat zvuk při naléhavém upozornění
      </Switch>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <Field label="Uchovat rozhovory" help="Po kolika hodinách se smažou přepisy a souhrny. Nevyřízená naléhavá upozornění a ta s volbou „Ponechat pro hlášení“ se nemažou nikdy." error={chyby.retence_hodin}>
          <NumberInput value={u.retence_hodin} onChange={(v) => patchU({ retence_hodin: v ?? Number.NaN })} min={1} max={720} unit="hodin" />
        </Field>
        <Field label="Eskalace po" help="Za jak dlouho bez převzetí se naléhavé upozornění zvýrazní, zesílí zvuk a odešle se push." error={chyby.eskalace_s}>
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
          <p className="max-w-2xl text-sm text-text-muted">Medvídci posílají události na tento počítač. Adresu zapíšete do config.h jako APP_URL.</p>
        </div>
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-[10rem_minmax(0,1fr)]">
          <Field label="Port" help="Výchozí 3001." error={chyby['brana.port']}>
            <NumberInput value={b.port} onChange={(v) => patchB({ port: v ?? Number.NaN })} min={1024} max={65535} steppers={false} />
          </Field>
          <Field label="Adresa pro medvídky (APP_URL)" help="IP adresa tohoto počítače v síti a port. Prázdné = medvídek nic neposílá a funguje jako dřív." error={chyby['brana.app_url']}>
            <TextInput value={b.app_url} onChange={(e) => patchB({ app_url: e.target.value })} placeholder="http://192.168.1.50:3001" spellCheck={false} inputMode="url" />
          </Field>
        </div>
      </div>
    </SettingsSection>
  );
}
