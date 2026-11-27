/**
 * VLASTNÍK: backend lane. Tohle je jen dočasná minimální verze ze scaffoldu (jen čtení),
 * aby šlo vyvíjet obrazovky. Backend ji nahradí plnou verzí (Document API, chokidar, zápis, historie).
 *
 * Kontrakt, který musí zůstat:
 *   getSnapshot(): Snapshot
 *   onChange(listener: () => void): () => void   – zavolá se po každé změně snapshotu
 */
import fs from 'node:fs';
import YAML from 'yaml';
import { Device, Settings, type Snapshot } from '../../shared/schema.js';
import { NASTAVENI_YAML, ZARIZENI_YAML } from '../paths.js';

const listeners = new Set<() => void>();

export function getSnapshot(): Snapshot {
  const nastaveni = Settings.parse(YAML.parse(fs.readFileSync(NASTAVENI_YAML, 'utf8')));
  const raw = YAML.parse(fs.readFileSync(ZARIZENI_YAML, 'utf8')) as { zarizeni: Record<string, unknown>[] };
  const zarizeni = raw.zarizeni.map((d) => Device.parse({ ...nastaveni.vychozi, ...d }));
  return { zarizeni, nastaveni, chybySouboru: [], demo: nastaveni.demo_rezim, cas: new Date().toISOString(), upozorneni: [], zive: {}, pinNastaven: false };
}

export function onChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
