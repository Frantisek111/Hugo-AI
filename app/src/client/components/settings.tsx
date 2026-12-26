import { useCallback, useEffect, useState } from 'react';
import { Check, KeyRound, Plus, Trash2 } from 'lucide-react';
import { wifiPassEnvKey, type Hlas, type TajnaHodnota, type WifiProfil } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { Badge, Banner, Button, Field, IconButton, TextInput, useToast } from '../ui';

/* ------------------------------------------------------------ tajné hodnoty */

const POPIS_TAJNE: Record<string, { nazev: string; napoveda: string }> = {
  ANTHROPIC_API_KEY: { nazev: 'Klíč Anthropic (Claude)', napoveda: 'Odpovědi medvídka a denní souhrny.' },
  SONIOX_API_KEY: { nazev: 'Klíč Soniox', napoveda: 'Rozpoznávání řeči dítěte.' },
  ELEVENLABS_API_KEY: { nazev: 'Klíč ElevenLabs', napoveda: 'Hlas medvídka.' },
  DEVICE_TOKEN: { nazev: 'Přístupový klíč medvídků', napoveda: 'Společné heslo, kterým se medvídci hlásí tomuto počítači.' },
  NTFY_TOPIC: { nazev: 'Téma ntfy', napoveda: 'Tajný název kanálu pro oznámení na telefon.' },
};

function popisTajne(klic: string, profily: WifiProfil[]) {
  const pevny = POPIS_TAJNE[klic];
  if (pevny) return pevny;
  const profil = profily.find((p) => wifiPassEnvKey(p.nazev) === klic);
  return {
    nazev: `Heslo k Wi-Fi${profil ? ` „${profil.nazev}“` : ''}`,
    napoveda: profil ? `Síť ${profil.ssid}. Heslo se zapíše do config.h při exportu.` : 'Heslo patří k Wi-Fi profilu, který už neexistuje.',
  };
}

function TajnyRadek({ t, profily, onUlozeno }: { t: TajnaHodnota; profily: WifiProfil[]; onUlozeno: () => void }) {
  const toast = useToast();
  const { nazev, napoveda } = popisTajne(t.klic, profily);
  const [editace, setEditace] = useState(false);
  const [hodnota, setHodnota] = useState('');
  const [busy, setBusy] = useState(false);
  const [chyba, setChyba] = useState<string | undefined>();

  async function ulozit() {
    if (!hodnota.trim()) {
      setChyba('Zadejte novou hodnotu.');
      return;
    }
    setBusy(true);
    try {
      await api.zmenitTajne(t.klic, hodnota.trim());
      toast.show({ tone: 'ok', text: `${nazev}: uloženo do souboru .env.` });
      setEditace(false);
      setHodnota('');
      setChyba(undefined);
      onUlozeno();
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Hodnotu se nepodařilo uložit.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0">
      {editace ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void ulozit();
          }}
        >
          <Field label={nazev} help={napoveda} error={chyba}>
            <TextInput type="password" autoComplete="new-password" disabled={busy} autoFocus value={hodnota} onChange={(e) => setHodnota(e.target.value)} placeholder="Vložte novou hodnotu" />
          </Field>
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="primary" aria-label={`Uložit – ${nazev}`} loading={busy} icon={<Check className="h-4 w-4" />}>Uložit</Button>
            <Button
              disabled={busy}
              onClick={() => {
                setEditace(false);
                setHodnota('');
                setChyba(undefined);
              }}
            >
              Zrušit
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <p className="font-medium">{nazev}</p>
            <p className="text-sm text-text-muted">{napoveda}</p>
          </div>
          <div className="flex items-center gap-3">
            {t.nastaveno ? (
              <code className="rounded-sm bg-surface-2 px-2.5 py-1.5 text-sm tabular-nums"><span className="sr-only">Uloženo</span><span aria-hidden>{t.maska}</span></code>
            ) : (
              <Badge tone="warn">Není nastaveno</Badge>
            )}
            <Button aria-label={`${t.nastaveno ? 'Změnit' : 'Nastavit'} – ${nazev}`} icon={<KeyRound className="h-4 w-4" />} onClick={() => setEditace(true)}>{t.nastaveno ? 'Změnit' : 'Nastavit'}</Button>
          </div>
        </div>
      )}
    </li>
  );
}

export function TajneSeznam({ profily, verze }: { profily: WifiProfil[]; verze: string }) {
  const [tajne, setTajne] = useState<TajnaHodnota[] | null>(null);
  const [chyba, setChyba] = useState<string | null>(null);

  const nacist = useCallback(async () => {
    try {
      // Staré společné PINy už od zavedení osobních účtů nic neodemykají.
      setTajne((await api.tajne()).filter((t) => t.klic !== 'STAFF_PIN' && t.klic !== 'TECH_PIN'));
      setChyba(null);
    } catch (e) {
      setChyba(e instanceof ApiChyba ? e.message : 'Klíče se nepodařilo načíst.');
    }
  }, []);

  // verze se mění s Wi-Fi profily: nový profil = nové políčko pro heslo
  useEffect(() => {
    void nacist();
  }, [nacist, verze]);

  if (chyba) return <Banner tone="danger" action={<Button onClick={() => void nacist()}>Zkusit znovu</Button>}>{chyba}</Banner>;
  if (!tajne) return <p role="status" className="text-text-muted">Načítám klíče…</p>;
  return (
    <ul className="divide-y divide-border">
      {tajne.map((t) => (
        <TajnyRadek key={t.klic} t={t} profily={profily} onUlozeno={nacist} />
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------ editory seznamů */

export function WifiEditor({ value, onChange }: { value: WifiProfil[]; onChange: (v: WifiProfil[]) => void }) {
  const upravit = (i: number, patch: Partial<WifiProfil>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? <p className="text-text-muted">Zatím žádný profil. Přidejte první síť, ke které se medvídci připojují.</p> : null}
      {value.map((p, i) => (
        <div key={i} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end">
          <Field label="Název profilu" help={i === 0 ? 'Podle něj vyberete síť u medvídka.' : undefined}>
            <TextInput aria-label={`Název profilu ${i + 1}`} value={p.nazev} onChange={(e) => upravit(i, { nazev: e.target.value })} maxLength={40} placeholder="Například Nemocnice" />
          </Field>
          <Field label="Název sítě (SSID)" help={i === 0 ? 'Přesně tak, jak se síť jmenuje na telefonu.' : undefined}>
            <TextInput aria-label={`Název sítě (SSID) pro profil ${p.nazev || i + 1}`} value={p.ssid} onChange={(e) => upravit(i, { ssid: e.target.value })} maxLength={64} placeholder="Například FN-Pacienti" />
          </Field>
          <IconButton label={`Odebrat profil ${p.nazev || i + 1}`} icon={<Trash2 className="h-5 w-5" />} variant="secondary" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => onChange([...value, { nazev: '', ssid: '' }])}>Přidat Wi-Fi profil</Button>
      </div>
    </div>
  );
}

export function OddeleniEditor({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? <p className="text-text-muted">Seznam je prázdný. Přidejte oddělení, ke kterým medvídky přiřadíte.</p> : null}
      {value.map((o, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <TextInput aria-label={`Oddělení ${i + 1}`} value={o} onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))} maxLength={80} />
          </div>
          <IconButton label={`Odebrat oddělení ${o || i + 1}`} icon={<Trash2 className="h-5 w-5" />} variant="secondary" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => onChange([...value, ''])}>Přidat oddělení</Button>
      </div>
    </div>
  );
}

export function HlasyEditor({ value, onChange }: { value: Hlas[]; onChange: (v: Hlas[]) => void }) {
  const upravit = (i: number, patch: Partial<Hlas>) => onChange(value.map((h, j) => (j === i ? { ...h, ...patch } : h)));
  return (
    <div className="flex flex-col gap-3">
      {value.length === 0 ? <p className="text-text-muted">Seznam hlasů je prázdný. Přidejte hlas z knihovny ElevenLabs.</p> : null}
      {value.map((h, i) => (
        <div key={i} className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto] sm:items-end">
          <Field label="Název hlasu" help={i === 0 ? 'Jak hlas uvidíte ve výběru.' : undefined}>
            <TextInput aria-label={`Název hlasu ${i + 1}`} value={h.nazev} onChange={(e) => upravit(i, { nazev: e.target.value })} maxLength={40} placeholder="Například Denisa" />
          </Field>
          <Field label="ID hlasu z ElevenLabs" help={i === 0 ? 'Dlouhý kód z knihovny hlasů na webu ElevenLabs.' : undefined}>
            <TextInput aria-label={`ID hlasu z ElevenLabs – ${h.nazev || i + 1}`} value={h.id} onChange={(e) => upravit(i, { id: e.target.value })} maxLength={64} spellCheck={false} />
          </Field>
          <IconButton label={`Odebrat hlas ${h.nazev || i + 1}`} icon={<Trash2 className="h-5 w-5" />} variant="secondary" onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div>
        <Button icon={<Plus className="h-4 w-4" />} onClick={() => onChange([...value, { nazev: '', id: '' }])}>Přidat hlas</Button>
      </div>
    </div>
  );
}
