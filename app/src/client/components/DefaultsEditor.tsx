import { useState } from 'react';
import { FIELDS, fieldsFor, type FieldMeta } from '@shared/fields';
import { VOICE_ID_VZOR } from '@shared/hlas';
import { FirmwareConfig, type Device, type FirmwareKey, type Settings } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { useToast, TabPanel, Tabs } from '../ui';
import { chybaPole } from '../ui/overeni';
import { SettingsSection } from './SettingsSection';
import { FieldControl } from './FieldControl';

type Value = Device[FirmwareKey];
type Entries = Partial<Record<FirmwareKey, Value>>;

/** nejčastější výchozí hodnoty pohromadě; jazyk se nastavuje při vydání dítěti, proto tu není */
const HLAVNI_KLICE = ['DEFAULT_VOLUME', 'LED_BRIGHTNESS', 'VOICE_ID', 'VOICE_SPEED'] as const;
const hlavniPole = HLAVNI_KLICE.map((k) => FIELDS.find((f) => f.klic === k)!);

const CASTI = [
  { id: 'hlavni', label: 'Hlavní' },
  { id: 'dite', label: 'Vyšetření' },
  { id: 'hlas', label: 'Hlas a osobnost' },
  { id: 'zvuk', label: 'Zvuk a mikrofon' },
  { id: 'rozhovor', label: 'Chování rozhovoru' },
] as const;

/** Textové pole s čárkou převede na číslo; ostatní hodnoty zůstanou. */
function normalizovat(meta: FieldMeta, input: Value): unknown {
  if (meta.typ !== 'cislo' && meta.typ !== 'rozsah') return input;
  if (typeof input === 'number') return input;
  const t = String(input).trim().replace(',', '.');
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(t) ? Number(t) : undefined;
}

// Popisy sdílíme s nastavením konkrétního medvídka. Údaje dítěte patří jen k vydání.
const polePro = (id: (typeof CASTI)[number]['id']) =>
  (id === 'hlavni' ? hlavniPole : fieldsFor(id)).filter((f) => f.klic !== 'CHILD_NAME' && f.klic !== 'CHILD_AGE');
const ukladane = CASTI.flatMap((c) => c.id === 'hlavni' ? [] : polePro(c.id));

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

  const dirtyKeys = (Object.keys(zmeny) as FirmwareKey[]).filter((k) => zmeny[k] !== undefined && String(zmeny[k]) !== String(settings.vychozi[k]));

  // Kontrola jen změněných polí
  const chyby: Record<string, string> = { ...poleChyby };
  const vychozi = { ...settings.vychozi };
  for (const k of dirtyKeys) {
    const meta = ukladane.find((f) => f.klic === k);
    if (!meta) continue;
    const parsed = normalizovat(meta, zmeny[k] as Value);
    const r = FirmwareConfig.shape[k].safeParse(parsed);
    if (!r.success) chyby[k] = chybaPole(r.error.issues[0]);
    else if (k === 'VOICE_ID' && !VOICE_ID_VZOR.test(String(parsed))) chyby[k] = 'ID hlasu musí mít 15 až 40 písmen nebo číslic.';
    else Object.assign(vychozi, { [k]: r.data });
  }
  const chybnePole = ukladane.find((f) => chyby[f.klic] && dirtyKeys.includes(f.klic as FirmwareKey));

  async function ulozit() {
    if (!dirtyKeys.length || chybnePole || saving) return;
    setSaving(true);
    setServerChyba(null);
    try {
      // Server očekává úplnou skupinu. Ani starší nastavení nesmí znovu předat údaje dítěte.
      await api.ulozitNastaveni({ vychozi: { ...vychozi, CHILD_NAME: '', CHILD_AGE: '' } });
      toast.show({ tone: 'ok', text: 'Výchozí hodnoty jsou uložené. Použijí se u nových medvídků.' });
      setZmeny({});
      setPoleChyby({});
    } catch (e) {
      setServerChyba(e instanceof ApiChyba ? e.message : 'Výchozí hodnoty se nepodařilo uložit.');
      if (e instanceof ApiChyba && e.data.pole) {
        setPoleChyby(Object.fromEntries(Object.entries(e.data.pole).map(([k, v]) => [k.replace(/^vychozi\./, ''), v])));
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <SettingsSection
      id="s-vychozi"
      title="Výchozí nastavení medvídků"
      description="Tyto hodnoty se použijí u nových medvídků. Jméno a věk dítěte zadávejte až při vydání medvídka."
      dirty={dirtyKeys.length > 0}
      saving={saving}
      invalid={Boolean(chybnePole)}
      error={chybnePole ? `Před uložením opravte pole „${chybnePole.stitek}“ v části „${CASTI.find((c) => c.id === chybnePole.zalozka)?.label}“.` : serverChyba}
      onReset={() => {
        setZmeny({});
        setPoleChyby({});
        setServerChyba(null);
      }}
      onSave={() => void ulozit()}
    >
      {settings.vychozi.CHILD_NAME || settings.vychozi.CHILD_AGE ? (
        <p role="status">Starší nastavení obsahuje údaje dítěte. Uložením změn je z výchozích hodnot odstraníte.</p>
      ) : null}
      <Tabs tabs={CASTI.map((c) => ({ id: c.id, label: c.label, badge: dirtyKeys.filter((k) => polePro(c.id).some((f) => f.klic === k)).length || undefined }))} value={cast} onChange={setCast} ariaLabel="Části výchozích hodnot" />
      {CASTI.map((c) => (
        <TabPanel key={c.id} id={c.id} value={cast} className="!pt-0 [&>div:first-child]:pt-0 [&>div:last-child]:pb-0">
          {polePro(c.id).map((meta) => (
            <FieldControl
              key={meta.klic}
              meta={meta}
              settings={settings}
              value={(zmeny[meta.klic as FirmwareKey] ?? settings.vychozi[meta.klic as FirmwareKey]) as Value}
              error={chyby[meta.klic]}
              onChange={(v) => {
                setServerChyba(null);
                setPoleChyby(({ [meta.klic]: _, ...ostatni }) => ostatni);
                setZmeny((z) => ({ ...z, [meta.klic as FirmwareKey]: v }));
              }}
            />
          ))}
        </TabPanel>
      ))}
    </SettingsSection>
  );
}
