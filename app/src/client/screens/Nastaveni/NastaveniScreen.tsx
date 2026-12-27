import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { FolderOpen } from 'lucide-react';
import { wifiPassEnvKey, type Hlas, type Snapshot, type WifiProfil } from '@shared/schema';
import { api, ApiChyba } from '../../api';
import { AlertsSettings } from '../../components/AlertsSettings';
import { DefaultsEditor } from '../../components/DefaultsEditor';
import { FirmwareSekce } from '../../components/FirmwareSekce';
import { OznameniBlok } from '../../components/OznameniBlok';
import { ParovaniSekce } from '../../components/ParovaniSekce';
import { SettingsSection } from '../../components/SettingsSection';
import { SpravceBrana } from '../../components/SpravceBrana';
import { HlasyEditor, OddeleniEditor, WifiEditor } from '../../components/settings';
import { TajneSeznam } from '../../components/TajneSeznam';
import { useDraft } from '../../hooks/useDraft';
import { useLive } from '../../hooks/useLive';
import { Button, Field, SkeletonRows, TextInput, useToast } from '../../ui';

function chybaZ(e: unknown, vychozi: string): string {
  if (!(e instanceof ApiChyba)) return vychozi;
  const pole = e.data.pole ? Object.values(e.data.pole).join(' ') : '';
  return pole ? `${e.message} ${pole}` : e.message;
}

/** Kontrola podle posledního stavu. Účty a návštěvy mimo tento přehled ověří server při uložení. */
function duvodyOddeleni(snapshot: Snapshot) {
  const duvody = new Map<string, string>();
  for (const o of Object.keys(snapshot.nastaveni.hlas_oddeleni)) {
    duvody.set(o, 'V části Hlas Huga nejdřív obnovte výchozí hlas tohoto oddělení a změnu uložte.');
  }
  for (const z of snapshot.zarizeni) {
    if (z.oddeleni) duvody.set(z.oddeleni, 'Nejdřív v části Zařízení přesuňte všechny medvídky z tohoto oddělení, včetně odpojených.');
  }
  for (const n of Object.values(snapshot.navstevy ?? {})) {
    if (n.oddeleni) duvody.set(n.oddeleni, 'Na oddělení probíhá návštěva. S úpravou počkejte na její ukončení.');
  }
  return duvody;
}

/** Část pro správce: vlastní komponenta, aby hooky běžely, až když je přihlášený správce. */
function NastaveniSpravce() {
  const { snapshot } = useLive();
  const { hash } = useLocation();
  const toast = useToast();
  const n = snapshot?.nastaveni;

  const wifi = useDraft<WifiProfil[]>(n?.wifi_profily ?? [], ['wifi_profily']);
  const odd = useDraft<string[]>(n?.oddeleni ?? [], ['oddeleni'],
    'Seznam oddělení se mezitím změnil. Před použitím tlačítka „Zahodit změny“ si poznamenejte své úpravy. Potom je zadejte do aktuálního seznamu.');
  const hlasy = useDraft<Hlas[]>(n?.hlasy ?? [], ['hlasy']);
  const firmware = useDraft(n?.firmware_slozka ?? '', ['firmware_slozka']);

  // Při přímém odkazu mohou modul i první snímek dorazit až po obnově posunu routerem.
  const pripraveno = !!snapshot && !!n;
  useLayoutEffect(() => {
    if (pripraveno && /^#s-[a-z-]+$/.test(hash)) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ block: 'start' });
    }
  }, [pripraveno, hash]);

  if (!snapshot || !n) return <SkeletonRows rows={4} columns={3} />;

  async function otevritSlozku() {
    try {
      await api.otevritSlozku();
    } catch (e) {
      toast.show({ tone: 'danger', text: chybaZ(e, 'Složku se nepodařilo otevřít.') });
    }
  }

  const wifiHotove = wifi.draft.map((p) => ({ nazev: p.nazev.trim(), ssid: p.ssid }));
  const wifiNeplatne = wifiHotove.some((p) => !p.nazev || !p.ssid.trim());
  // Názvy se při ukládání hesla převádějí na klíče bez diakritiky a interpunkce.
  const duplicitniProfil = new Set(wifiHotove.map((p) => wifiPassEnvKey(p.nazev))).size !== wifiHotove.length;
  const oddeleni = odd.draft;
  const oddeleniHotova = oddeleni.map((o) => o.trim());
  const odebrana = n.oddeleni.filter((o) => !oddeleniHotova.includes(o));
  const duvody = duvodyOddeleni(snapshot);
  const blokovane = odebrana.find((o) => duvody.has(o));
  const chybaOddeleni = oddeleniHotova.includes('') ? 'Vyplňte nebo odeberte prázdný název oddělení.'
    : new Set(oddeleniHotova).size !== oddeleniHotova.length ? 'Každé oddělení musí mít jiný název.'
    : blokovane ? `Vraťte oddělení „${blokovane}“ do seznamu. ${duvody.get(blokovane)}` : null;
  const chybaHlasu = hlasy.draft.some((h) => !h.nazev.trim() || !h.id.trim()) ? 'U každého hlasu vyplňte název a ID.' : null;

  return (
    <div className="flex max-w-4xl flex-col gap-6 [overflow-wrap:anywhere] [&_h2]:scroll-mt-24">
      <ParovaniSekce />
      <FirmwareSekce />

      <SettingsSection
        id="s-tajne"
        title="Klíče a hesla"
        description="U uložených hodnot vidíte jen jejich stav. Vlastní heslo a PIN změníte v nabídce svého účtu."
      >
        <TajneSeznam profily={n.wifi_profily} upravaWifi={wifi.dirty || wifi.saving} />
      </SettingsSection>

      <AlertsSettings settings={n} />

      <SettingsSection
        id="s-wifi"
        title="Wi-Fi profily"
        description="Pro jinou síť použijte nový název profilu. Mezery na začátku i konci názvu sítě zůstanou zachované. Po uložení zadejte heslo v části Klíče a hesla."
        dirty={wifi.dirty}
        saving={wifi.saving}
        invalid={wifi.invalid || wifiNeplatne || duplicitniProfil}
        error={wifi.error ?? (wifi.dirty && wifiNeplatne ? 'U každého profilu vyplňte název i název sítě.' : wifi.dirty && duplicitniProfil ? 'Zvolte různé názvy profilů. Rozdíl jen ve velikosti písmen, diakritice nebo interpunkci nestačí.' : null)}
        onReset={wifi.reset}
        onCheck={wifi.onCheck}
        onSave={() => void wifi.save({ wifi_profily: wifiHotove }, 'Wi-Fi profily jsou uložené.')}
      >
        <WifiEditor value={wifi.draft} onChange={wifi.setDraft} />
      </SettingsSection>

      <SettingsSection
        id="s-oddeleni"
        title="Oddělení"
        description="Přejmenováním se původní oddělení odebere a vznikne nové. Před odebráním nebo přejmenováním zkontrolujte přiřazení medvídků, uživatelů a návštěv."
        dirty={odd.dirty}
        saving={odd.saving}
        invalid={odd.invalid || Boolean(chybaOddeleni)}
        error={odd.error ?? (odd.dirty ? chybaOddeleni : null)}
        onReset={odd.reset}
        onCheck={odd.onCheck}
        onSave={() => void odd.save({ oddeleni: oddeleniHotova }, 'Oddělení jsou uložená.')}
      >
        <OddeleniEditor
          value={oddeleni}
          duvody={duvody}
          odebrana={odd.zastarale ? [] : odebrana}
          onChange={odd.setDraft}
        />
      </SettingsSection>

      <DefaultsEditor settings={n} />

      <SettingsSection
        id="s-hlasy"
        title="Hlasy pro nové medvídky"
        description="Z těchto hlasů můžete vybrat výchozí hlas. Hlas pro jednotlivá oddělení a ukázky najdete v části Hlas Huga."
        dirty={hlasy.dirty}
        saving={hlasy.saving}
        invalid={hlasy.invalid || Boolean(chybaHlasu)}
        error={hlasy.error ?? (hlasy.dirty ? chybaHlasu : null)}
        onReset={hlasy.reset}
        onCheck={hlasy.onCheck}
        onSave={() => void hlasy.save({ hlasy: hlasy.draft.map((h) => ({ nazev: h.nazev.trim(), id: h.id.trim() })) }, 'Hlasy jsou uložené.')}
      >
        <HlasyEditor value={hlasy.draft} onChange={hlasy.setDraft} />
      </SettingsSection>

      <SettingsSection
        id="s-slozky"
        title="Složky a soubory"
        description="Kam se zapisuje config.h a kde najdete data aplikace."
        dirty={firmware.dirty}
        saving={firmware.saving}
        invalid={firmware.invalid || !firmware.draft.trim()}
        error={firmware.error ?? (firmware.dirty && !firmware.draft.trim() ? 'Zadejte složku pro soubor config.h.' : null)}
        onReset={firmware.reset}
        onCheck={firmware.onCheck}
        onSave={() => void firmware.save({ firmware_slozka: firmware.draft.trim() }, 'Složka firmwaru je uložená.')}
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
