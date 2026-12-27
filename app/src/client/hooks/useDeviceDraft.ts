import { useEffect, useRef, useState } from 'react';
import { FIELDS, type FieldMeta } from '@shared/fields';
import { Device, DevicePatch } from '@shared/schema';
import { api, ApiChyba } from '../api';
import { upravaZarizeni, zpetnaUprava } from '../lib/upravaZarizeni';
import { chybaPole } from '../ui/overeni';

type Key = FieldMeta['klic'];
type Value = Device[Key];
type Draft = Partial<Record<Key, { input: Value; original: Value; mac: string }>>;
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
  const pending = useRef(false);
  const [saved, setSaved] = useState<{ before: Device; after: Device }>();
  const liveDevice = saved?.before === device ? saved.after : device;

  // Stejná změna už přišla v živém snímku. Nesmí se znovu objevit jako návrh po další úpravě.
  useEffect(() => {
    setDraft((current) => {
      let next = current;
      for (const field of FIELDS) {
        const key = field.klic;
        const entry = current[key];
        if (!entry || entry.original === liveDevice[key]) continue;
        const value = parsedValue(field, entry.input);
        if (value !== liveDevice[key] && value !== entry.original) continue;
        if (next === current) next = { ...current };
        delete next[key];
      }
      return next;
    });
  }, [liveDevice]);

  const errors: Errors = { ...serverErrors };
  const patch: Partial<Record<Key, Value>> = {};
  const dirtyKeys: Key[] = [];
  const conflicts: FieldMeta[] = [];
  for (const field of FIELDS) {
    const key = field.klic;
    const entry = draft[key];
    if (!entry) continue;
    const value = parsedValue(field, entry.input);
    const result = Device.shape[key].safeParse(value);
    if (result.success && result.data === liveDevice[key]) continue;
    dirtyKeys.push(key);
    if (entry.original !== liveDevice[key] || entry.mac !== liveDevice.mac) conflicts.push(field);
    if (result.success) patch[key] = result.data;
    else {
      const issue = result.error.issues[0];
      errors[key] = issue ? chybaPole(issue) : 'Zkontrolujte hodnotu pole.';
    }
  }

  function change(field: FieldMeta, input: Value) {
    const key = field.klic;
    setSaveError('');
    setServerErrors((current) => ({ ...current, [key]: undefined }));
    setDraft((current) => {
      const next = { ...current };
      if (input === liveDevice[key]) delete next[key];
      else next[key] = { input, original: current[key]?.original ?? liveDevice[key], mac: current[key]?.mac ?? liveDevice.mac };
      return next;
    });
  }

  function discard() {
    setDraft({});
    setServerErrors({});
    setSaveError('');
  }

  function loadConflicts() {
    const next = { ...draft };
    const errors = { ...serverErrors };
    for (const { klic } of conflicts) {
      delete next[klic];
      delete errors[klic];
    }
    setDraft(next);
    setServerErrors(errors);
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
    if (pending.current || saving || conflicts.length || !dirtyKeys.length || dirtyKeys.some((key) => errors[key])) return false;
    const validated = DevicePatch.safeParse(patch);
    if (!validated.success) return false;
    pending.current = true;
    setSaving(true);
    setSaveError('');
    try {
      const request = upravaZarizeni(liveDevice, validated.data, navsteva);
      const after = await api.ulozit(device.id, request);
      setSaved({ before: device, after });
      discard();
      return zpetnaUprava(after, request);
    } catch (error) {
      setSaveError(error instanceof ApiChyba ? error.message : 'Změny se nepodařilo uložit.');
      if (error instanceof ApiChyba && error.data.pole) setServerErrors(error.data.pole);
      return false;
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return {
    value: (key: Key) => draft[key]?.input ?? liveDevice[key],
    errors,
    count: dirtyKeys.length,
    invalid: dirtyKeys.some((key) => errors[key]),
    conflicts,
    loadConflicts,
    saving,
    saveError,
    change,
    finishEditing,
    discard,
    save,
  };
}
