import { Settings, type SettingsPatch, type Snapshot } from '@shared/schema';

export type RevizeNastaveni = NonNullable<Snapshot['revize_nastaveni']>;
export const ZMENA_NASTAVENI = 'Nastavení se mezitím změnilo. Zkontrolujte aktuální hodnoty.';

/** Do hlavičky patří jen verze skupin, které formulář skutečně přepíše. */
export function revizeSekce(
  verze: RevizeNastaveni | undefined, klice: readonly (keyof Settings)[],
): RevizeNastaveni | null {
  if (!klice.length || !verze) return null;
  const vybrane: RevizeNastaveni = {};
  for (const klic of klice) {
    const v = verze[klic];
    if (!Object.hasOwn(Settings.shape, klic) || typeof v !== 'string' || !/^[0-9a-f]{64}$/.test(v)) return null;
    vybrane[klic] = v;
  }
  return vybrane;
}

export function stejnaRevize(a: RevizeNastaveni | null, b: RevizeNastaveni | null) {
  return !!a && !!b && Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([k, v]) => b[k as keyof Settings] === v);
}

/** Pořadí řádků zachováme. Pořadí klíčů objektu se při zápisu do YAML může změnit. */
function shoda(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => shoda(v, b[i]));
  return !Array.isArray(b) && Object.keys(a).length === Object.keys(b).length
    && Object.entries(a).every(([k, v]) => Object.hasOwn(b, k) && shoda(v, (b as Record<string, unknown>)[k]));
}

export function odpovidaZmenam(nastaveni: Settings, zmena: SettingsPatch) {
  return Object.entries(zmena).every(([klic, hodnota]) => shoda(hodnota, nastaveni[klic as keyof Settings]));
}

/** Zápis potvrzuje úplná odpověď Centra. Výchozí hodnoty pro staré soubory nesmějí nahradit chybějící údaje. */
export function potvrzeneNastaveni(odpoved: unknown, zmena: SettingsPatch): Settings | null {
  const vysledek = Settings.safeParse(odpoved);
  if (!vysledek.success || !shoda(vysledek.data, odpoved)) return null;
  return odpovidaZmenam(vysledek.data, zmena) ? vysledek.data : null;
}

export function platnyServerNtfy(hodnota: string): boolean {
  try {
    const url = new URL(hodnota);
    return url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash
      && !/[?#\\\s]/.test(hodnota) && /^https:\/\//i.test(hodnota);
  } catch {
    return false;
  }
}
