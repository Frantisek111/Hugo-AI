/**
 * Mobilní přístup (aplikace HUGO pro Android): volitelný, výchozí VYPNUTO. HUGO_MOBIL=1 v .env:
 *  - Vite poslouchá i v místní síti (API dál jen na 127.0.0.1, telefon chodí přes proxy Vite),
 *  - ochrana „jen místní aplikace“ pustí kromě localhostu i adresy TOHOTO počítače (IPv4 v síti) – cizí doménová jména
 *    ne, takže ochrana proti DNS rebindingu zůstává,
 *  - správa (uživatelé, párování, firmware, IRIS, nastavení) z telefonu nikdy: jen na počítači HUGO Centra.
 */
import os from 'node:os';
import { getSecret } from './secrets.js';

export const mobilniPristup = (): boolean => ['1', 'true', 'ano'].includes(getSecret('HUGO_MOBIL').trim().toLowerCase());

/** IPv4 adresy tohoto počítače v síti (bez loopbacku) */
export function adresyTohotoPocitace(): Set<string> {
  const adresy = new Set<string>();
  for (const rozhrani of Object.values(os.networkInterfaces())) {
    for (const a of rozhrani ?? []) if (a.family === 'IPv4' && !a.internal) adresy.add(a.address);
  }
  return adresy;
}

/** host z hlavičky Host („192.168.1.50:5173“) je adresa tohoto počítače a mobilní přístup je zapnutý */
export function jeMobilniHost(host: string, adresy: Set<string> = adresyTohotoPocitace()): boolean {
  if (!mobilniPristup()) return false;
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(host.trim());
  return Boolean(m && adresy.has(m[1]));
}
