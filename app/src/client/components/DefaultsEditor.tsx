import { useState } from 'react';
import { FIELDS, fieldsFor, type FieldMeta } from '@shared/fields';
import { FirmwareConfig, type Device, type FirmwareKey, type Settings } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useToast, TabPanel, Tabs } from '../ui';
import { SettingsSection } from './SettingsSection';
import { FieldControl } from './FieldControl';

type Value = Device[FirmwareKey];
type Entries = Partial<Record<FirmwareKey, Value>>;

/** nejčastější výchozí hodnoty pohromadě; jazyk se nastavuje při vydání dítěti, proto tu není */
const HLAVNI_KLICE = ['DEFAULT_VOLUME', 'LED_BRIGHTNESS', 'VOICE_ID', 'VOICE_SPEED'] as const;
const hlavniPole = HLAVNI_KLICE.map((k) => FIELDS.find((f) => f.klic === k)!);

const CASTI = [
  { id: 'hlavni', label: 'Hlavní' },
  { id: 'dite', label: 'Dítě a vyšetření' },
  { id: 'hlas', label: 'Hlas a osobnost' },
  { id: 'zvuk', label: 'Zvuk a mikrofon' },
  { id: 'rozhovor', label: 'Chování rozhovoru' },
] as const;

/** Textové pole s čárkou převede na číslo; ostatní hodnoty zůstanou. */
function normalizovat(meta: FieldMeta, input: Value): unknown {
  if (meta.klic === 'CHILD_AGE' || (meta.typ !== 'cislo' && meta.typ !== 'rozsah')) return input;
  if (typeof input === 'number') return input;
  const t = String(input).trim().replace(',', '.');
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t) ? Number(t) : undefined;
}

function zpravaChyby(issue: { code: string; message: string } | undefined): string {
  if (!issue) return 'Zkontrolujte hodnotu pole.';
  if (issue.code === 'invalid_type') return 'Zadejte číslo.';
  if (issue.code === 'invalid_enum_value') return 'Vyberte platnou možnost.';
  return issue.message;
}

const polePro = (id: (typeof CASTI)[number]['id']): FieldMeta[] => (id === 'hlavni' ? hlavniPole : fieldsFor(id));

/**
 * Výchozí hodnoty pro nové medvídky a pro tlačítko „Výchozí“ v detailu.
 * Kontrolu rozsahů dělá stejné schéma jako server (FirmwareConfig).
 */
export function DefaultsEditor({ settings }: { settings: Settings }) {
  const toast = useToast();
  const [cast, setCast] = useState<string>('hlavni');
  const [zmeny, setZmeny] = useState<Entries>({});
  const [saving, setSaving] = useState(false);
  const [serverChyba, setServerChyba] = useState<string | null>(null);
  const [poleChyby, setPoleChyby] = useState<Record<string, string>>({});

  const ukladane: FieldMeta[] = CASTI.flatMap((c) => (c.id === 'hlavni' ? [] : fieldsFor(c.id)));

  const dirtyKeys = (Object.keys(zmeny) as FirmwareKey[]).filter((k) => zmeny[k] !== undefined && String(zmeny[k]) !== String(settings.vychozi[k]));

  // Kontrola jen změněných polí
  const chyby: Record<string, string> = { ...poleChyby };
  const novaHodnota: Partial<Record<FirmwareKey, unknown>> = {};
  for (const k of dirtyKeys) {
    const meta = ukladane.find((f) => f.klic === k);
    if (!meta) continue;
    const parsed = normalizovat(meta, zmeny[k] as Value);
    const r = FirmwareConfig.shape[k].safeParse(parsed);
    if (r.success) novaHodnota[k] = r.data;
    else chyby[k] = zpravaChyby(r.error.issues[0]);
  }
  const maChyby = dirtyKeys.some((k) => chyby[k]);

  async function ulozit() {
    if (!dirtyKeys.length || maChyby) return;
    setSaving(true);
    setServerChyba(null);
    try {
      await api.ulozitNastaveni({ vychozi: { ...settings.vychozi, ...novaHodnota } as Settings['vychozi'] });
      toast.show({ tone: 'ok', text: 'Výchozí hodnoty jsou uložené. Použijí se u nových medvídků.' });
      setZmeny({});
      setPoleChyby({});
    } catch (e) {
      setServerChyba(e instanceof ApiChyba ? e.message : 'Výchozí hodnoty se nepodařilo uložit.');
      if (e instanceof ApiChyba && e.data.pole) setPoleChyby(e.data.pole);
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="s-vychozi"
      title="Výchozí nastavení medvídků"
      description="Tyto hodnoty dostane každý nový medvídek. Slouží také jako cíl tlačítka „Výchozí“ u každého nastavení v detailu."
      dirty={dirtyKeys.length > 0}
      saving={saving}
      error={serverChyba}
      onReset={() => {
        setZmeny({});
        setPoleChyby({});
        setServerChyba(null);
      }}
      onSave={() => void ulozit()}
    >
      <Tabs tabs={CASTI.map((c) => ({ id: c.id, label: c.label, badge: dirtyKeys.filter((k) => polePro(c.id).some((f) => f.klic === k)).length || undefined }))} value={cast} onChange={setCast} ariaLabel="Části výchozích hodnot" />
      {CASTI.map((c) => (
        <TabPanel key={c.id} id={c.id} value={cast} className="pt-2">
          {polePro(c.id).map((meta) => (
            <FieldControl
              key={meta.klic}
              meta={meta}
              settings={settings}
              value={(zmeny[meta.klic as FirmwareKey] ?? settings.vychozi[meta.klic as FirmwareKey]) as Value}
              error={chyby[meta.klic]}
              onChange={(v) => setZmeny((z) => ({ ...z, [meta.klic as FirmwareKey]: v }))}
            />
          ))}
        </TabPanel>
      ))}
    </SettingsSection>
  );
}
