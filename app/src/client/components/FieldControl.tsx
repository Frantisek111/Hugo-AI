import { useId, useState } from 'react';
import { cz, type FieldMeta, type Moznost } from '@shared/fields';
import type { Device, Settings } from '@shared/schema';
import { jasNaProcenta, procentaNaJas } from '@shared/jas';
import { wifiProExport } from '@shared/wifi';
import { Button, Field, Select, Slider, Switch, TextInput, useFieldCtx } from '../ui';
import { CONTROL_BASE, controlBorder } from '../ui/Field';

type Value = Device[FieldMeta['klic']];

export interface FieldControlProps {
  meta: FieldMeta;
  value: Value;
  error?: string;
  settings: Settings;
  onChange: (value: Value) => void;
  onBlur?: () => void;
  showDefault?: boolean;
}

function asText(value: Value) {
  return typeof value === 'number' ? String(value).replace('.', ',') : value;
}

function choicesFor(field: FieldMeta, settings: Settings): Moznost[] {
  if (field.typ === 'oddeleni') return [{ hodnota: '', stitek: 'Bez oddělení' }, ...settings.oddeleni.map((name) => ({ hodnota: name, stitek: name }))];
  if (field.typ === 'wifi') {
    const available = settings.wifi_profily.filter((p) => wifiProExport(p.nazev, settings.wifi_profily).stav === 'vybrany');
    return [{ hodnota: '', stitek: 'Bez profilu' }, ...available.map((profile) => ({ hodnota: profile.nazev, stitek: profile.nazev }))];
  }
  if (field.typ === 'hlas') return settings.hlasy.map((voice) => ({ hodnota: voice.id, stitek: voice.nazev }));
  return [...(field.moznosti ?? [])];
}

function Control({ meta: field, value, settings, onChange, onBlur, customVoice, setCustomVoice }: FieldControlProps & {
  customVoice: boolean;
  setCustomVoice: (open: boolean) => void;
}) {
  const context = useFieldCtx();
  const extraId = useId();

  // jas LED: v aplikaci 0–100 %, medvídek (LED_BRIGHTNESS, config jas) má 0–255
  if (field.klic === 'LED_BRIGHTNESS') {
    const numeric = Number(String(value).replace(',', '.'));
    const procenta = Number.isFinite(numeric) ? jasNaProcenta(numeric) : 0;
    const describedBy = [context?.describedBy, extraId].filter(Boolean).join(' ');
    const zText = (text: string) => {
      const t = text.trim();
      onChange(/^\d{1,3}$/.test(t) ? procentaNaJas(Number(t)) : text);
    };
    return (
      <>
        <div className="grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]">
          <Slider id={`${extraId}-slider`} value={procenta} min={0} max={100} step={1} ariaLabel={`${field.stitek}, posuvník`} valueText={`${procenta} %`} onChange={(p) => onChange(procentaNaJas(Number(p)))} />
          <TextInput aria-describedby={describedBy} className="tabular-nums" value={Number.isFinite(numeric) ? String(procenta) : String(value)} suffix="%" inputMode="numeric" onChange={(event) => zText(event.target.value)} onBlur={onBlur} />
        </div>
        <p id={extraId} className="text-sm text-text-muted">Rozsah 0 až 100 %</p>
      </>
    );
  }

  switch (field.typ) {
    case 'textarea':
      return <textarea id={context?.id} aria-describedby={context?.describedBy} aria-invalid={context?.invalid} className={`${CONTROL_BASE} ${controlBorder(Boolean(context?.invalid))} py-2`} rows={3} value={value} onChange={(event) => onChange(event.target.value)} />;
    case 'prepinac':
      return <Switch ariaLabel={field.stitek} checked={value === 1} onChange={(checked) => onChange(checked ? 1 : 0)} />;
    case 'vyber':
    case 'oddeleni':
    case 'wifi':
    case 'hlas': {
      const choices = choicesFor(field, settings);
      let selected = choices.findIndex((choice) => choice.hodnota === value);
      const missingWifi = selected < 0 && field.typ === 'wifi';
      if (selected < 0 && field.typ !== 'hlas') {
        selected = choices.length;
        choices.push({ hodnota: value, stitek: missingWifi ? 'Nedostupný profil „' + value + '“' : String(value) });
      }
      const showCustom = field.typ === 'hlas' && (customVoice || selected < 0);
      const options = choices.map((choice, index) => ({
        value: String(index), label: choice.stitek, ...(missingWifi && index === selected && { disabled: true }),
      }));
      if (field.typ === 'hlas') options.push({ value: 'custom', label: 'Vlastní ID hlasu' });
      return (
        <>
          <Select options={options} zalomit={field.typ === 'wifi' || field.typ === 'oddeleni'} value={showCustom ? 'custom' : String(selected)} onChange={(selection) => {
            setCustomVoice(selection === 'custom');
            const choice = choices[Number(selection)];
            if (choice) onChange(choice.hodnota);
          }} />
          {showCustom && <div className="mt-2 space-y-1"><label htmlFor={extraId} className="text-sm">Vlastní ID hlasu</label><TextInput id={extraId} value={value} onChange={(event) => onChange(event.target.value)} /></div>}
        </>
      );
    }
    case 'cislo':
    case 'rozsah': {
      const { min, max, krok, jednotka } = field;
      const numeric = Number(String(value).replace(',', '.'));
      const describedBy = [context?.describedBy, extraId].filter(Boolean).join(' ');
      const sliderValue = Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Number.isFinite(numeric) ? numeric : min ?? 0));
      return (
        <>
          <div className={field.typ === 'rozsah' ? 'grid min-w-0 items-center gap-3 sm:grid-cols-[minmax(0,1fr)_7rem]' : 'w-28'}>
            {field.typ === 'rozsah' && min !== undefined && max !== undefined && <Slider id={`${extraId}-slider`} value={sliderValue} min={min} max={max} step={krok} ariaLabel={`${field.stitek}, posuvník`} valueText={`${cz(sliderValue)} ${jednotka ?? ''}`.trim()} onChange={onChange} />}
            <TextInput aria-describedby={describedBy} className="tabular-nums" value={asText(value)} suffix={jednotka} inputMode={krok && krok >= 1 && (min ?? 0) >= 0 ? 'numeric' : 'decimal'} onChange={(event) => onChange(event.target.value)} onBlur={onBlur} />
          </div>
          {min !== undefined && max !== undefined && <p id={extraId} className="text-sm text-text-muted">Rozsah {cz(min)} až {cz(max)}{jednotka ? ` ${jednotka}` : ''}</p>}
        </>
      );
    }
    default:
      return <TextInput value={value} onChange={(event) => onChange(event.target.value)} />;
  }
}

export function FieldControl(props: FieldControlProps) {
  const { meta: field, value, error, settings, onChange, showDefault } = props;
  const [customVoice, setCustomVoice] = useState(false);
  const defaults = settings.vychozi;
  const defaultValue = showDefault && field.firmware && field.klic in defaults ? defaults[field.klic as keyof typeof defaults] : undefined;
  const reset = defaultValue === undefined || asText(value) === asText(defaultValue) ? undefined : (
    <Button variant="ghost" aria-label={`Výchozí hodnota: ${field.stitek}`} onClick={() => { setCustomVoice(false); onChange(defaultValue); }}>Výchozí</Button>
  );
  return (
    <Field label={field.stitek} help={field.napoveda} error={error} action={reset} className="min-w-0 border-t border-border py-4 first:border-t-0">
      <Control {...props} customVoice={customVoice} setCustomVoice={setCustomVoice} />
    </Field>
  );
}
