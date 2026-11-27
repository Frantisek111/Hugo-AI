/** Co fáze 2 potřebuje od jádra (storage, SSE, historie, tajemství). Naplní events/start.ts, v testech falešné. */
import type { Device, Settings } from '../../shared/schema.js';

export type KlicTajemstvi = 'ANTHROPIC_API_KEY' | 'DEVICE_TOKEN' | 'STAFF_PIN' | 'NTFY_TOPIC';

export interface Jadro {
  getDevice(id: string): Device | undefined;
  getSettings(): Settings;
  pridatFakt(id: string, fakt: string): void;
  /** pošle všem nový snapshot */
  notifyChange(): void;
  publishSse(event: 'upozorneni' | 'rozhovor', data: unknown): void;
  appendHistory(changes: { zarizeni: string; pole: string; stara: unknown; nova: unknown }[]): void;
  /** aktuální hodnota z .env, "" když není nastavená */
  getSecret(klic: KlicTajemstvi): string;
}
