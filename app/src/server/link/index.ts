/** Živé spojení s medvídky pro HTTP rozhraní Centra. Při spuštění ho dodá správce spojení. */
import type { ConfigZprava, PrikazZprava } from '../../shared/protokol.js';
import type { PrikazVysledek, SpojeniZarizeni } from '../../shared/udalosti.js';

/** Příkaz bez id (id doplní link). */
export type PrikazBezId = PrikazZprava extends infer P ? (P extends unknown ? Omit<P, 'id' | 'typ'> : never) : never;

export interface Link {
  /** Před změnou přiřazení trvale zablokuje spárované zařízení do potvrzení smazání paměti. */
  pripravitVraceni(id: string): void;
  /** Je medvídek s tímto id právě připojený a spárovaný? */
  pripojeno(id: string): boolean;
  /** Živý stav spojení (pro snapshot i kontroly, např. v_rozhovoru před OTA). */
  spojeni(id: string): SpojeniZarizeni | undefined;
  /**
   * Pošle příkaz a čeká na ack (max 8 s). Při odpojení → { ok:false, zprava: MEDVIDEK_ODPOJEN }.
   * Timeout → { ok:false, zprava:'Medvídek neodpověděl.' }.
   */
  prikaz(id: string, p: PrikazBezId): Promise<PrikazVysledek>;
  /** Pošle config (celý, když `zmeny` chybí; jinak jen tato pole). Při odpojení → false (pošle se celý při připojení). */
  posliConfig(id: string, zmeny?: Omit<ConfigZprava, 'typ'>): boolean;
  /** Token pro OTA stahování: true když patří spárovanému medvídkovi (vrací jeho id), jinak null. */
  overToken(token: string): string | null;
}

/** Podle této zprávy poznají i HTTP trasy odpojení během odesílání příkazu. */
export const MEDVIDEK_ODPOJEN = 'Medvídek je odpojený.';
const offline: PrikazVysledek = { ok: false, zprava: MEDVIDEK_ODPOJEN };

let impl: Link = {
  pripravitVraceni: () => {},
  pripojeno: () => false,
  spojeni: () => undefined,
  prikaz: async () => offline,
  posliConfig: () => false,
  overToken: () => null,
};

export const link: Link = {
  pripravitVraceni: (id) => impl.pripravitVraceni(id),
  pripojeno: (id) => impl.pripojeno(id),
  spojeni: (id) => impl.spojeni(id),
  prikaz: (id, p) => impl.prikaz(id, p),
  posliConfig: (id, z) => impl.posliConfig(id, z),
  overToken: (t) => impl.overToken(t),
};

export function registerLink(next: Link): void {
  impl = next;
}
