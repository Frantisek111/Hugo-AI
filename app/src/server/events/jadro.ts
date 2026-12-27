/** Co fáze 2 a spojení s medvídky potřebují od jádra (storage, SSE, historie, tajemství). Naplní events/start.ts, v testech falešné. */
import type { Device, DevicePatch, Settings } from '../../shared/schema.js';

export type KlicTajemstvi = 'ANTHROPIC_API_KEY' | 'NTFY_TOPIC';

export interface Jadro {
  getDevice(id: string): Device | undefined;
  getSettings(): Settings;
  seznamZarizeni(): Device[];
  /** nové zařízení s výchozím nastavením */
  pridejZarizeni(zadani: { nazev: string; oddeleni: string }): Device;
  /** Funkce dostane aktuální záznam po načtení YAML, ještě před zápisem změny. */
  upravZarizeni(id: string, zmena: DevicePatch | ((zarizeni: Device) => DevicePatch)): Device;
  pridatFakt(id: string, fakt: string): void;
  smazatPamet(id: string): void;
  /** po každé změně yaml i po notifyChange(); vrací odhlášení */
  onChange(posluchac: () => void): () => void;
  /** pošle všem nový snapshot */
  notifyChange(): void;
  publishSse(event: 'upozorneni' | 'rozhovor', data: unknown): void;
  appendHistory(changes: { zarizeni: string; pole: string; stara: unknown; nova: unknown }[]): void;
  /** aktuální hodnota z .env, "" když není nastavená */
  getSecret(klic: KlicTajemstvi): string;
}
