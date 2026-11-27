import { AKTIVITY, type Device, type Snapshot } from '../shared/schema.js';

export function demoOverlay(devices: Device[], live: Snapshot['zive'], tick: number, now: string): Device[] {
  return devices.map((device, index) => {
    if (Object.hasOwn(live, device.id)) return device;
    if (device.stav === 'nabíjí') {
      return { ...device, baterie: Math.min(100, (device.baterie ?? 0) + Math.floor(tick / 2)) };
    }
    if (device.stav !== 'online') return device;
    return {
      ...device,
      aktivita: AKTIVITY[(tick + index) % AKTIVITY.length],
      baterie: device.baterie === null ? null : Math.max(0, device.baterie - Math.floor(((tick + index) % 12) / 4)),
      posledni_aktivita: now,
    };
  });
}
