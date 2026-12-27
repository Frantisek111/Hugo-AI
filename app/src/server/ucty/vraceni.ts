import { createHmac, randomBytes } from 'node:crypto';
import type { Device } from '../../shared/schema.js';

// Změna po restartu vyžaduje novou kontrolu údajů před smazáním.
const klic = randomBytes(32);

/** Použít medvídka z přehledu včetně MAC z registru. Výpadek spojení nesmí bránit vrácení. */
export function revizeVraceni(d: Device, navsteva: string | null): string {
  return createHmac('sha256', klic)
    .update(JSON.stringify([d.id, d.mac, d.oddeleni, d.nazev, d.umisteni, navsteva, d.CHILD_NAME, d.CHILD_AGE]))
    .digest('hex');
}
