import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import type { Hlas, WifiProfil } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useLive } from '../hooks/useLive';
import { useDraft } from '../hooks/useDraft';
import { Button, Field, PageHeader, TextInput, Switch, useToast } from '../ui';
import { AlertsSettings } from '../components/AlertsSettings';
import { DefaultsEditor } from '../components/DefaultsEditor';
import { SettingsSection } from '../components/SettingsSection';
import { HlasyEditor, OddeleniEditor, TajneSeznam, WifiEditor } from '../components/settings';

function chybaZ(e: unknown, vychozi: string): string {
  if (!(e instanceof ApiChyba)) return vychozi;
  const pole = e.data.pole ? Object.values(e.data.pole).join(' ') : '';
  return pole ? `${e.message} ${pole}` : e.message;
}

/** Ukládání jedné sekce: pošle jen její část a ohlásí výsledek. */
function useSectionSave() {
  const toast = useToast();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(patch: Parameters<typeof api.ulozitNastaveni>[0], hotovo: string, onOk: () => void) {
    setSaving(true);
    setError(null);
    try {
      await api.ulozitNastaveni(patch);
      toast.show({ tone: 'ok', text: hotovo });
      onOk();
    } catch (e) {
      setError(chybaZ(e, 'Nastavení se nepodařilo uložit.'));
    } finally {
      setSaving(false);
    }
  }
  return { save, saving, error, setError };
}

export default function Nastaveni() {
  const { snapshot } = useLive();
  const toast = useToast();
  const n = snapshot?.nastaveni;

  const wifi = useDraft<WifiProfil[]>(n?.wifi_profily ?? []);
  const oddeleni = useDraft<string[]>(n?.oddeleni ?? []);
  const hlasy = useDraft<Hlas[]>(n?.hlasy ?? []);
  const firmware = useDraft<string>(n?.firmware_slozka ?? '');

  const sWifi = useSectionSave();
  const sOdd = useSectionSave();
  const sHlasy = useSectionSave();
  const sFw = useSectionSave();
  const [demoBusy, setDemoBusy] = useState(false);

  if (!snapshot || !n) {
    return <p role="status" className="py-20 text-center text-text-muted">Načítám nastavení…</p>;
  }

  async function prepnoutDemo(zapnuto: boolean) {
    setDemoBusy(true);
    try {
      await api.ulozitNastaveni({ demo_rezim: zapnuto });
      toast.show({ tone: 'ok', text: zapnuto ? 'Demo režim je zapnutý.' : 'Demo režim je vypnutý. Zobrazují se hodnoty ze souboru.' });
    } catch (e) {
      toast.show({ tone: 'danger', text: chybaZ(e, 'Demo režim se nepodařilo přepnout.') });
    } finally {
      setDemoBusy(false);
    }
  }

  async function otevritSlozku() {
    try {
      await api.otevritSlozku();
    } catch (e) {
      toast.show({ tone: 'danger', text: chybaZ(e, 'Složku se nepodařilo otevřít.') });
    }
  }

  const wifiHotove = wifi.draft.map((p) => ({ nazev: p.nazev.trim(), ssid: p.ssid.trim() }));
  const wifiNeplatne = wifiHotove.some((p) => !p.nazev || !p.ssid);
  const duplicitniProfil = new Set(wifiHotove.map((p) => p.nazev.toLowerCase())).size !== wifiHotove.length;

  return (
    <div className="flex max-w-4xl flex-col gap-8">
      <PageHeader title="Nastavení" description="Společné nastavení pro všechny medvídky. Změny platí pro nová zařízení a pro příští export do firmwaru." />

      <SettingsSection id="s-demo" title="Demo režim" description="V demo režimu se stav, baterie a poslední aktivita medvídků v přehledu samy mírně mění, aby aplikace působila živě. Do souborů se nic nezapisuje.">
        <Switch checked={n.demo_rezim} onChange={(v) => void prepnoutDemo(v)} disabled={demoBusy}>
          Demo režim je {n.demo_rezim ? 'zapnutý' : 'vypnutý'}
        </Switch>
      </SettingsSection>

      <SettingsSection
        id="s-tajne"
        title="Klíče a hesla"
        description="Uložené jsou v souboru .env, který se nikdy neukládá do gitu. Prohlížeč vidí jen zkrácenou podobu, celou hodnotu nikdy."
      >
        <TajneSeznam profily={n.wifi_profily} verze={n.wifi_profily.map((p) => p.nazev).join('|')} />
      </SettingsSection>

      <AlertsSettings settings={n} />

      <SettingsSection
        id="s-wifi"
        title="Wi-Fi profily"
        description="Síť, ke které se medvídek připojí. Název sítě je tady, heslo najdete výše v Klíčích a heslech (po uložení profilu se tam objeví nové políčko)."
        dirty={wifi.dirty}
        saving={sWifi.saving}
        error={sWifi.error ?? (wifi.dirty && wifiNeplatne ? 'U každého profilu vyplňte název i název sítě.' : wifi.dirty && duplicitniProfil ? 'Názvy profilů se nesmí opakovat.' : null)}
        onReset={() => {
          wifi.reset();
          sWifi.setError(null);
        }}
        onSave={() => {
          if (wifiNeplatne || duplicitniProfil) return;
          void sWifi.save({ wifi_profily: wifiHotove }, 'Wi-Fi profily jsou uložené.', wifi.markSaved);
        }}
      >
        <WifiEditor value={wifi.draft} onChange={wifi.setDraft} />
      </SettingsSection>

      <SettingsSection
        id="s-oddeleni"
        title="Oddělení"
        description="Seznam, ze kterého vybíráte oddělení u medvídka a ve filtru přehledu."
        dirty={oddeleni.dirty}
        saving={sOdd.saving}
        error={sOdd.error}
        onReset={() => {
          oddeleni.reset();
          sOdd.setError(null);
        }}
        onSave={() => void sOdd.save({ oddeleni: oddeleni.draft.map((o) => o.trim()).filter(Boolean) }, 'Oddělení jsou uložená.', oddeleni.markSaved)}
      >
        <OddeleniEditor value={oddeleni.draft} onChange={oddeleni.setDraft} />
      </SettingsSection>

      <DefaultsEditor settings={n} />

      <SettingsSection
        id="s-hlasy"
        title="Hlasy"
        description="Hlasy z ElevenLabs, které můžete vybrat u medvídka v části Hlas a osobnost."
        dirty={hlasy.dirty}
        saving={sHlasy.saving}
        error={sHlasy.error}
        onReset={() => {
          hlasy.reset();
          sHlasy.setError(null);
        }}
        onSave={() => void sHlasy.save({ hlasy: hlasy.draft.map((h) => ({ nazev: h.nazev.trim(), id: h.id.trim() })) }, 'Hlasy jsou uložené.', hlasy.markSaved)}
      >
        <HlasyEditor value={hlasy.draft} onChange={hlasy.setDraft} />
      </SettingsSection>

      <SettingsSection
        id="s-firmware"
        title="Složky a soubory"
        description="Kam se zapisuje config.h a kde najdete data aplikace."
        dirty={firmware.dirty}
        saving={sFw.saving}
        error={sFw.error}
        onReset={() => {
          firmware.reset();
          sFw.setError(null);
        }}
        onSave={() => void sFw.save({ firmware_slozka: firmware.draft.trim() }, 'Složka firmwaru je uložená.', firmware.markSaved)}
      >
        <Field label="Složka sketche Arduino" help="Sem „Zapsat do firmware“ uloží config.h. Cesta může být relativní ke složce app. Proměnná FIRMWARE_DIR v .env ji přebíjí.">
          <TextInput value={firmware.draft} onChange={(e) => firmware.setDraft(e.target.value)} spellCheck={false} />
        </Field>
        <div>
          <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => void otevritSlozku()}>Otevřít složku s daty</Button>
        </div>
      </SettingsSection>
    </div>
  );
}
