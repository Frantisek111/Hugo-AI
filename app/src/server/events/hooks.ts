/**
 * Spojka mezi jádrem backendu (fáze 1, storage + routes) a fází 2 (události, upozornění).
 * Jádro volá tyto funkce; fáze 2 je naplní (VLASTNÍK: lane „backend-alerts").
 * Podpisy jsou kontrakt – neměnit bez orchestrátora.
 */
import type { Device, Snapshot } from '../../shared/schema.js';

type Faze2 = {
  /** doplní snapshot o upozornění, živé heartbeaty a pinNastaven */
  snapshot(): Pick<Snapshot, 'upozorneni' | 'zive' | 'pinNastaven' | 'spojeni' | 'cekajiciNaParovani' | 'techPinNastaven' | 'navstevy'>;
  /** přepíše stav/aktivitu/posledni_aktivita podle heartbeatu skutečných medvídků (z živého spojení) */
  overlay(devices: Device[]): Device[];
  /** staff klikl „Nové dítě": zvýší nove_dite_seq, smaže přepisy a souhrn zařízení (kromě chráněných upozornění) */
  noveDite(id: string): Promise<void>;
  /** zařízení bylo smazáno */
  smazano(id: string): Promise<void>;
};

let impl: Faze2 = {
  snapshot: () => ({ upozorneni: [], zive: {}, pinNastaven: false }),
  overlay: (d) => d,
  noveDite: async () => {},
  smazano: async () => {},
};

export const faze2 = {
  snapshot: () => impl.snapshot(),
  overlay: (d: Device[]) => impl.overlay(d),
  noveDite: (id: string) => impl.noveDite(id),
  smazano: (id: string) => impl.smazano(id),
};

/** Fáze 2 zavolá při startu serveru. */
export function registerFaze2(next: Faze2): void {
  impl = next;
}
