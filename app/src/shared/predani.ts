import { z } from 'zod';
import { Device } from './schema.js';

/** Údaje z okamžiku výběru. ID patří do cesty, zamýšlená nová místnost do těla vydání. */
export const CilPredani = Device.pick({ oddeleni: true, nazev: true, umisteni: true })
  .extend({ mac: z.string().max(17) }).strict();
export type CilPredani = z.infer<typeof CilPredani>;

/** Do výběru nikdy nekopírujeme celý záznam s poznámkou, údaji dítěte nebo nastavením. */
export function cilPredani({ mac, oddeleni, nazev, umisteni }: CilPredani): CilPredani {
  return { mac, oddeleni, nazev, umisteni };
}

/** Porovnává údaje u stejného ID. I prázdná původní místnost je součástí výběru. */
export function stejnyCil(a: CilPredani, b: CilPredani): boolean {
  return a.mac === b.mac && a.oddeleni === b.oddeleni && a.nazev === b.nazev && a.umisteni === b.umisteni;
}
