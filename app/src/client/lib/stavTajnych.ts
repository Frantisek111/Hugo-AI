import { PEVNE_TAJNE, StavTajne, type WifiProfil } from '@shared/schema';
import { wifiProExport } from '@shared/wifi';

function stejnyProfil(a: WifiProfil | null, b: WifiProfil | null) {
  return a === null || b === null ? a === b : a.nazev === b.nazev && a.ssid === b.ssid;
}

/** Staré PINy a klíč brány nejsou v této části nastavení spravovatelné. */
export function stavTajne(raw: unknown): StavTajne | null {
  const zaznam = StavTajne.safeParse(raw);
  return zaznam.success ? zaznam.data : null;
}

/** Seznam může přijít dříve než snímek s novým názvem sítě. Nikdy nekombinujeme jejich údaje. */
export function seznamTajnych(raw: unknown, profily: readonly WifiProfil[]): StavTajne[] | null {
  if (!Array.isArray(raw)) return null;
  const ocekavane = new Map<string, WifiProfil | null>(PEVNE_TAJNE.map((klic) => [klic, null] as const));
  for (const p of profily) {
    const wifi = wifiProExport(p.nazev, profily);
    if (wifi.stav === 'vybrany') ocekavane.set(wifi.klic, wifi.profil);
  }
  if (ocekavane.size !== raw.length) return null;
  const vysledek: StavTajne[] = [];
  for (const radek of raw) {
    const t = stavTajne(radek);
    if (!t) return null;
    const profil = ocekavane.get(t.klic);
    if (profil === undefined || !stejnyProfil(profil, t.profil)) return null;
    ocekavane.delete(t.klic);
    vysledek.push(t);
  }
  return vysledek;
}

export function potvrzenaTajna(raw: unknown, puvodni: StavTajne): StavTajne | null {
  const t = stavTajne(raw);
  if (!t?.nastaveno || t.klic !== puvodni.klic || !stejnyProfil(t.profil, puvodni.profil)) return null;
  return !puvodni.nastaveno && t.revize === puvodni.revize ? null : t;
}
