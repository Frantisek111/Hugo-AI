import type { UpravaZarizeni } from '@shared/api';
import { Device, type DevicePatch } from '@shared/schema';

/** Jen hodnoty odpovídající změně. Místnost nevyžaduje kopii údajů o dítěti ani paměti. */
export function upravaZarizeni(pred: Device, zmena: DevicePatch, navsteva: string | null): UpravaZarizeni {
  const hodnoty = Object.fromEntries(Object.keys(zmena).map((klic) => [klic, pred[klic as keyof DevicePatch]]));
  return { ...zmena, navsteva, pred_zmenou: { mac: pred.mac, oddeleni: pred.oddeleni, hodnoty } };
}

function shodne(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Kontrolujeme i syrové hodnoty. Schéma starších souborů doplňuje chybějící údaje a opravuje ID hlasu. */
export function potvrzenaUprava(id: string, uprava: UpravaZarizeni, odpoved: unknown): Device | null {
  const stav = Device.safeParse(odpoved);
  if (!stav.success || stav.data.id !== id) return null;
  const { pred_zmenou, navsteva: _navsteva, ...zmena } = uprava;
  if (stav.data.mac !== pred_zmenou.mac || stav.data.oddeleni !== (zmena.oddeleni ?? pred_zmenou.oddeleni)) return null;
  const puvodni = odpoved as Record<string, unknown>;
  if (!Object.hasOwn(puvodni, 'mac') || Object.entries(zmena).some(([klic, hodnota]) =>
    !Object.hasOwn(puvodni, klic) || !shodne(puvodni[klic], hodnota))) return null;
  return stav.data;
}

/** Vrácení je nový podmíněný zápis. Smí se dotknout jen skutečně upravených polí. */
export function zpetnaUprava(ulozene: Device, uprava: UpravaZarizeni): UpravaZarizeni {
  const zpet = Object.entries(uprava.pred_zmenou.hodnoty)
    .filter(([klic, hodnota]) => !shodne(ulozene[klic as keyof DevicePatch], hodnota));
  return upravaZarizeni(ulozene, Object.fromEntries(zpet), uprava.navsteva);
}
