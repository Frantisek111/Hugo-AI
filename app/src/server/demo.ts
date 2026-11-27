import { AKTIVITY, type Device, type Snapshot } from '../shared/schema.js';

export function demoOverlay(devices: Device[], live: Snapshot['zive'], tick: number, now: string): Device[] {
  return devices.map((device, index) => {
    if (Object.hasOwn(live, device.id) || device.stav === 'údržba') return device;
    const phase = (tick + index * 3) % 12;
    const stav = device.stav === 'nabíjí' ? device.stav
      : phase === 11 ? 'chyba'
      : phase === 10 ? 'offline'
      : phase === 0 ? device.stav : 'online';
    const delta = stav === 'nabíjí' ? Math.floor(tick / 2) : -(Math.floor(phase / 3));
    return {
      ...device,
      stav,
      aktivita: stav === 'online' ? AKTIVITY[phase % AKTIVITY.length] : 'klid',
      baterie: Math.max(0, Math.min(100, device.baterie + delta)),
      posledni_aktivita: stav === 'offline' ? device.posledni_aktivita : now,
    };
  });
}
