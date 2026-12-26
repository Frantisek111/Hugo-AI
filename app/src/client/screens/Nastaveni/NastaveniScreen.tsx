import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { wifiPassEnvKey, type Hlas, type WifiProfil } from '@shared/schema';
import { api, ApiChyba } from '../../api';
import { AlertsSettings } from '../../components/AlertsSettings';
import { DefaultsEditor } from '../../components/DefaultsEditor';
import { FirmwareSekce } from '../../components/FirmwareSekce';
import { OznameniBlok } from '../../components/OznameniBlok';
import { ParovaniSekce } from '../../components/ParovaniSekce';
import { SettingsSection } from '../../components/SettingsSection';
import { SpravceBrana } from '../../components/SpravceBrana';
import { HlasyEditor, OddeleniEditor, TajneSeznam, WifiEditor } from '../../components/settings';
import { useDraft } from '../../hooks/useDraft';
import { useLive } from '../../hooks/useLive';
import { Button, Field, SkeletonRows, TextInput, useToast } from '../../ui';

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

/** Část pro správce: vlastní komponenta, aby hooky běžely, až když je přihlášený správce. */
function NastaveniSpravce() {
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

  if (!n) return <SkeletonRows rows={4} columns={3} />;

  async function otevritSlozku() {
    try {
      await api.otevritSlozku();
    } catch (e) {
      toast.show({ tone: 'danger', text: chybaZ(e, 'Složku se nepodařilo otevřít.') });
    }
  }

  const wifiHotove = wifi.draft.map((p) => ({ nazev: p.nazev.trim(), ssid: p.ssid.trim() }));
  const wifiNeplatne = wifiHotove.some((p) => !p.nazev || !p.ssid);
  // Názvy se při ukládání hesla převádějí na klíče bez diakritiky a interpunkce.
  const duplicitniProfil = new Set(wifiHotove.map((p) => wifiPassEnvKey(p.nazev))).size !== wifiHotove.length;
  const oddeleniHotova = oddeleni.draft.map((o) => o.trim());
  const chybaOddeleni = oddeleniHotova.includes('') ? 'Vyplňte nebo odeberte prázdný název oddělení.'
    : new Set(oddeleniHotova).size !== oddeleniHotova.length ? 'Každé oddělení musí mít jiný název.' : null;
  const chybaHlasu = hlasy.draft.some((h) => !h.nazev.trim() || !h.id.trim()) ? 'U každého hlasu vyplňte název a ID.' : null;

  return (
    <div className="flex max-w-4xl flex-col gap-6">
      <ParovaniSekce />
      <FirmwareSekce />

      <SettingsSection
        id="s-tajne"
        title="Klíče a hesla"
        description="Uložené klíče a hesla k sítím se zobrazují jen ve zkrácené podobě. Vlastní heslo a PIN změníte v nabídce svého účtu."
      >
        <TajneSeznam profily={n.wifi_profily} verze={n.wifi_profily.map((p) => p.nazev).join('|')} />
      </SettingsSection>

      <AlertsSettings settings={n} />

      <SettingsSection
        id="s-wifi"
        title="Wi-Fi profily"
        description="Po uložení profilu zadejte heslo k síti v části Klíče a hesla. Po přejmenování profilu zkontrolujte i heslo."
        dirty={wifi.dirty}
        saving={sWifi.saving}
        invalid={wifiNeplatne || duplicitniProfil}
        error={sWifi.error ?? (wifi.dirty && wifiNeplatne ? 'U každého profilu vyplňte název i název sítě.' : wifi.dirty && duplicitniProfil ? 'Zvolte různé názvy profilů. Rozdíl jen ve velikosti písmen, diakritice nebo interpunkci nestačí.' : null)}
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
        description="Seznam, ze kterého vybíráte oddělení u medvídka a v horní liště."
        dirty={oddeleni.dirty}
        saving={sOdd.saving}
        invalid={Boolean(chybaOddeleni)}
        error={oddeleni.dirty && chybaOddeleni || sOdd.error}
        onReset={() => {
          oddeleni.reset();
          sOdd.setError(null);
        }}
        onSave={() => void sOdd.save({ oddeleni: oddeleniHotova }, 'Oddělení jsou uložená.', oddeleni.markSaved)}
      >
        <OddeleniEditor value={oddeleni.draft} onChange={oddeleni.setDraft} />
      </SettingsSection>

      <DefaultsEditor settings={n} />

      <SettingsSection
        id="s-hlasy"
        title="Hlasy pro nové medvídky"
        description="Z těchto hlasů můžete vybrat výchozí hlas. Hlas pro jednotlivá oddělení a ukázky najdete v části Hlas Huga."
        dirty={hlasy.dirty}
        saving={sHlasy.saving}
        invalid={Boolean(chybaHlasu)}
        error={hlasy.dirty && chybaHlasu || sHlasy.error}
        onReset={() => {
          hlasy.reset();
          sHlasy.setError(null);
        }}
        onSave={() => void sHlasy.save({ hlasy: hlasy.draft.map((h) => ({ nazev: h.nazev.trim(), id: h.id.trim() })) }, 'Hlasy jsou uložené.', hlasy.markSaved)}
      >
        <HlasyEditor value={hlasy.draft} onChange={hlasy.setDraft} />
      </SettingsSection>

      <SettingsSection
        id="s-slozky"
        title="Složky a soubory"
        description="Kam se zapisuje config.h a kde najdete data aplikace."
        dirty={firmware.dirty}
        saving={sFw.saving}
        invalid={!firmware.draft.trim()}
        error={firmware.dirty && !firmware.draft.trim() ? 'Zadejte složku pro soubor config.h.' : sFw.error}
        onReset={() => {
          firmware.reset();
          sFw.setError(null);
        }}
        onSave={() => void sFw.save({ firmware_slozka: firmware.draft.trim() }, 'Složka firmwaru je uložená.', firmware.markSaved)}
      >
        <Field label="Složka projektu Arduino" help="Sem se při zápisu nastavení uloží soubor config.h. Cestu můžete zadat od složky app. Přednost má cesta FIRMWARE_DIR v souboru .env.">
          <TextInput value={firmware.draft} onChange={(e) => firmware.setDraft(e.target.value)} spellCheck={false} />
        </Field>
        <div>
          <Button icon={<FolderOpen className="h-4 w-4" />} onClick={() => void otevritSlozku()}>Otevřít složku s daty</Button>
        </div>
      </SettingsSection>
    </div>
  );
}

/** Nastavení → Obecné: oznámení na tomto počítači (kdokoli) a část správce. */
export default function NastaveniObecne() {
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="n-pocitac" className="flex max-w-4xl flex-col gap-3">
        <h2 id="n-pocitac" className="text-base">Tento počítač</h2>
        <OznameniBlok />
        <p className="text-text-muted">
          Zkratky na počítači: <kbd className="rounded-sm border border-border-strong bg-surface-2 px-1.5">/</kbd> hledání,{' '}
          <kbd className="rounded-sm border border-border-strong bg-surface-2 px-1.5">N</kbd> vydat medvídka,{' '}
          <kbd className="rounded-sm border border-border-strong bg-surface-2 px-1.5">Esc</kbd> zavřít panel nebo okno.
        </p>
      </section>

      <section aria-labelledby="n-spravce" className="flex flex-col gap-3">
        <h2 id="n-spravce" className="text-base">Správce</h2>
        <SpravceBrana>
          <NastaveniSpravce />
        </SpravceBrana>
      </section>
    </div>
  );
}
