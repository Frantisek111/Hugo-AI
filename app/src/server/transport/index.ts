/**
 * VLASTNÍK: backend lane.
 * Jak se konfigurace dostane do medvídka. Teď FileTransport (soubory), později WifiTransport.
 */
import type { Device } from '../../shared/schema.js';

export interface DeviceTransport {
  readonly nazev: string;
  /** Pošle/zpřístupní konfiguraci medvídkovi. */
  odeslatKonfiguraci(device: Device): Promise<void>;
  /** Načte živý stav (stav, baterie, aktivita) – null když transport stav neumí. */
  nacistStav(id: string): Promise<Pick<Device, 'stav' | 'aktivita' | 'baterie' | 'posledni_aktivita'> | null>;
}
