import { createHmac, randomBytes } from 'node:crypto';
import type { Device } from '../../shared/schema.js';

// Po restartu musí personál seznam znovu zkontrolovat. Klíč zůstává jen v tomto procesu.
const klic = randomBytes(32);

/** Zařízení z přehledu má aktuální MAC. Pořadí faktů určuje význam indexu při mazání. */
export function revizePameti(d: Device, navsteva: string | null): string {
  return createHmac('sha256', klic)
    .update(JSON.stringify([d.id, d.mac, d.oddeleni, navsteva, d.pamet]))
    .digest('hex');
}
