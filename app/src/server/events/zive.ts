/**
 * Živý stav medvídků: poslední heartbeat jen v paměti; počítadlo „Nové dítě" (nove_dite_seq) a čas
 * posledního stisknutí v data/zive.json, aby přežily restart.
 */
import type { Device } from '../../shared/schema.js';
import { FW_NA_AKTIVITU, type EvStav, type ZivyStav } from '../../shared/udalosti.js';
import type { z } from 'zod';
import { nactiText, zapisAtomicky } from './soubory.js';

export const ONLINE_MS = 30_000;

interface NoveDite { nove_dite_seq: number; nove_dite_cas: string }

export class Zive {
  private heartbeaty = new Map<string, ZivyStav>();
  private deti = new Map<string, NoveDite>();

  constructor(private readonly soubor: string, private readonly now: () => number) {
    try {
      const text = nactiText(soubor);
      if (text) this.deti = new Map(Object.entries(JSON.parse(text) as Record<string, NoveDite>));
    } catch {
      console.warn('Soubor data/zive.json je poškozený, počítadlo „Nové dítě" začíná znovu.');
    }
  }

  heartbeat(id: string, ev: z.infer<typeof EvStav>): void {
    const { stav, rssi, free_ram, fw, hlasitost, uptime_s } = ev;
    this.heartbeaty.set(id, { posledni_heartbeat: new Date(this.now()).toISOString(), stav, rssi, free_ram, fw, hlasitost, uptime_s });
  }

  mapa(): Record<string, ZivyStav> {
    return Object.fromEntries(this.heartbeaty);
  }

  private jeOnline(z: ZivyStav): boolean {
    return this.now() - Date.parse(z.posledni_heartbeat) < ONLINE_MS;
  }

  online(): string[] {
    return [...this.heartbeaty].filter(([, z]) => this.jeOnline(z)).map(([id]) => id).sort();
  }

  /** medvídky, které se někdy ozvaly, dostanou stav podle heartbeatu */
  overlay(devices: Device[]): Device[] {
    return devices.map((d) => {
      const z = this.heartbeaty.get(d.id);
      if (!z) return d;
      const online = this.jeOnline(z);
      return {
        ...d,
        stav: !online ? 'offline' : z.stav === 'error' ? 'chyba' : 'online',
        aktivita: online ? FW_NA_AKTIVITU[z.stav] : 'klid',
        posledni_aktivita: z.posledni_heartbeat,
      };
    });
  }

  seq(id: string): number {
    return this.deti.get(id)?.nove_dite_seq ?? 0;
  }

  /** ms posledního „Nové dítě"; události starší než tohle patří předchozímu dítěti */
  casNovehoDitete(id: string): number {
    const cas = this.deti.get(id)?.nove_dite_cas;
    return cas ? Date.parse(cas) : 0;
  }

  noveDite(id: string): void {
    this.deti.set(id, { nove_dite_seq: this.seq(id) + 1, nove_dite_cas: new Date(this.now()).toISOString() });
    zapisAtomicky(this.soubor, `${JSON.stringify(Object.fromEntries(this.deti), null, 2)}\n`);
  }

  /** počítadlo zůstává: nové zařízení se stejným id nesmí začít od nuly */
  zapomenout(id: string): void {
    this.heartbeaty.delete(id);
  }
}
