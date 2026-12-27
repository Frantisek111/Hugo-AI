import { WifiProfil, wifiPassEnvKey } from './schema.js';

/** Pouze prázdný výběr znamená provoz bez sítě. Heslo patří právě jednomu uloženému profilu. */
export function wifiProExport(nazev: string, profily: readonly WifiProfil[]):
  | { stav: 'vybrany'; profil: WifiProfil; klic: string }
  | { stav: 'zadny' | 'chybi' | 'kolize' } {
  if (nazev === '') return { stav: 'zadny' };
  if (typeof nazev !== 'string' || !nazev.trim()) return { stav: 'chybi' };
  const shody = profily.filter((p) => p?.nazev === nazev);
  if (!shody.length) return { stav: 'chybi' };
  if (shody.length !== 1) return { stav: 'kolize' };
  const profil = WifiProfil.safeParse(shody[0]);
  if (!profil.success || !profil.data.ssid.trim()) return { stav: 'chybi' };
  const klic = wifiPassEnvKey(nazev);
  if (profily.some((p) => typeof p?.nazev === 'string' && p.nazev !== nazev && wifiPassEnvKey(p.nazev) === klic)) {
    return { stav: 'kolize' };
  }
  return { stav: 'vybrany', profil: profil.data, klic };
}
