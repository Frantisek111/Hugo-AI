import { useState } from 'react';
import { FIELDS, type FieldMeta } from '@shared/fields';
import { Device, DevicePatch } from '@shared/schema';
import { api, ApiChyba } from '../api';

type Key = FieldMeta['klic'];
type Value = Device[Key];
type Draft = Partial<Record<Key, { input: Value; original: Value }>>;
type Errors = Partial<Record<Key, string>>;

function parsedValue(field: FieldMeta, input: Value): unknown {
  if (field.klic === 'CHILD_AGE' || (field.typ !== 'cislo' && field.typ !== 'rozsah')) return input;
  if (typeof input === 'number') return input;
  const normalized = input.trim().replace(',', '.');
  return /^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized) ? Number(normalized) : undefined;
}

export function useDeviceDraft(device: Device, navsteva: string | null) {
  const [draft, setDraft] = useState<Draft>({});
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<{ before: Device; after: Device }>();
  const liveDevice = saved?.before === device ? saved.after : device;

  const errors: Errors = { ...serverErrors };
  const patch: Partial<Record<Key, Value>> = {};
  const dirtyKeys: Key[] = [];
  let changedUnderneath = false;
  for (const field of FIELDS) {
    const key = field.klic;
    const entry = draft[key];
    if (!entry) continue;
    const value = parsedValue(field, entry.input);
    const result = Device.shape[key].safeParse(value);
    if (result.success && result.data === liveDevice[key]) continue;
    dirtyKeys.push(key);
    changedUnderneath ||= entry.original !== liveDevice[key];
    if (result.success) patch[key] = result.data;
    else {
      const issue = result.error.issues[0];
      errors[key] = issue?.code === 'invalid_type' ? 'Zadejte číslo.'
        : issue?.code === 'invalid_enum_value' ? 'Vyberte platnou možnost.'
          : issue?.message ?? 'Zkontrolujte hodnotu pole.';
      if (issue?.code === 'too_big' && issue.type === 'string') errors[key] = `Nejvýše ${issue.maximum} znaků.`;
    }
  }

  function change(field: FieldMeta, input: Value) {
    const key = field.klic;
    setSaveError('');
    setServerErrors((current) => ({ ...current, [key]: undefined }));
    setDraft((current) => {
      const next = { ...current };
      if (input === liveDevice[key]) delete next[key];
      else next[key] = { input, original: current[key]?.original ?? liveDevice[key] };
      return next;
    });
  }

  function discard() {
    setDraft({});
    setServerErrors({});
    setSaveError('');
  }

  function finishEditing(field: FieldMeta) {
    const key = field.klic;
    setDraft((current) => {
      const entry = current[key];
      if (!entry || parsedValue(field, entry.input) !== liveDevice[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  async function save() {
    if (saving || !dirtyKeys.length || dirtyKeys.some((key) => errors[key])) return false;
    const validated = DevicePatch.safeParse(patch);
    if (!validated.success) return false;
    setSaving(true);
    setSaveError('');
    try {
      const after = await api.ulozit(device.id, validated.data, navsteva);
      setSaved({ before: device, after });
      discard();
      return true;
    } catch (error) {
      setSaveError(error instanceof ApiChyba ? error.message : 'Změny se nepodařilo uložit.');
      if (error instanceof ApiChyba && error.data.pole) setServerErrors(error.data.pole);
      return false;
    } finally {
      setSaving(false);
    }
  }

  return {
    value: (key: Key) => draft[key]?.input ?? liveDevice[key],
    errors,
    count: dirtyKeys.length,
    invalid: dirtyKeys.some((key) => errors[key]),
    changedUnderneath,
    saving,
    saveError,
    change,
    finishEditing,
    discard,
    save,
  };
}
