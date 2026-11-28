/**
 * Spojka mezi cestami zařízení (registrují se dřív) a knihou návštěv, kterou založí fáze 2.
 * Dokud se nezaregistruje (testy jiných částí), nic nedělá.
 */
import type { KnihaNavstev } from './kniha.js';

export type Navstevy = {
  vydat(...a: Parameters<KnihaNavstev['vydat']>): unknown;
  ukoncit: KnihaNavstev['ukoncit'];
  upravit: KnihaNavstev['upravit'];
  aktivni: KnihaNavstev['aktivni'];
};

let impl: Navstevy = { vydat: () => undefined, ukoncit: () => {}, upravit: () => {}, aktivni: () => undefined };

export const navstevy: Navstevy = {
  vydat: (v) => impl.vydat(v),
  ukoncit: (id) => impl.ukoncit(id),
  upravit: (id, z) => impl.upravit(id, z),
  aktivni: (id) => impl.aktivni(id),
};

export function registrovatNavstevy(next: Navstevy): void {
  impl = next;
}
