import type { Device } from '../../shared/schema.js';
import { storage, type YamlStorage } from '../storage/index.js';

export interface DeviceTransport {
  readonly nazev: string;
  odeslatKonfiguraci(device: Device): Promise<void>;
  nacistStav(id: string): Promise<Pick<Device, 'stav' | 'aktivita' | 'baterie' | 'posledni_aktivita'> | null>;
}

export class FileTransport implements DeviceTransport {
  readonly nazev = 'Soubor';
  private readonly store: YamlStorage;

  constructor(store: YamlStorage = storage) {
    this.store = store;
  }

  async odeslatKonfiguraci({ id, ...config }: Device): Promise<void> {
    this.store.patch(id, config);
  }

  async nacistStav(): Promise<null> {
    return null;
  }
}

export class WifiTransport implements DeviceTransport {
  readonly nazev = 'Wi-Fi';

  async odeslatKonfiguraci(): Promise<void> {
    // TODO: Zařízení si vyzvedne konfiguraci z autentizovaného GET /api/zarizeni/:id/config.
    throw new Error('Odesílání konfigurace přes Wi-Fi zatím není dostupné.');
  }

  async nacistStav(): Promise<null> {
    // TODO: Využít poslední heartbeat přihlášeného zařízení.
    return null;
  }
}
