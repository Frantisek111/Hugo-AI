/** V provozu vede cesta z oddělení přes místní TLS proxy. Vývojové Vite má vlastní režim pro testy v síti. */
import os from 'node:os';
import { getSecret } from './secrets.js';

/** Jedna adresa pro proxy i Android. Zkrácené zápisy IP a jiné úpravy jména parserem URL nepřijímáme. */
export function adresaOddeleni(): string | undefined {
  if (process.env.HUGO_MOBIL !== '1') return;
  const vstup = process.env.HUGO_MOBIL_ORIGIN ?? '';
  const m = /^https:\/\/([a-z0-9.-]+)(?::([1-9]\d{0,4}))?\/?$/i.exec(vstup);
  if (!m) return;
  const jmeno = m[1].toLowerCase();
  if (jmeno.length > 253 || jmeno.split('.').some((cast) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(cast))) return;
  if (/(^|\.)localhost$/.test(jmeno) || /^(?:127|0)\./.test(jmeno)) return;
  try {
    const url = new URL(vstup);
    if (url.hostname === jmeno) return url.origin;
  } catch { /* neplatná IPv4 nebo port */ }
}

export const mobilniPristup = (): boolean => process.env.NODE_ENV === 'production'
  ? Boolean(adresaOddeleni())
  : ['1', 'true', 'ano'].includes(getSecret('HUGO_MOBIL').trim().toLowerCase());

/** IPv4 adresy tohoto počítače v síti (bez loopbacku) */
export function adresyTohotoPocitace(): Set<string> {
  const adresy = new Set<string>();
  for (const rozhrani of Object.values(os.networkInterfaces())) {
    for (const a of rozhrani ?? []) if (a.family === 'IPv4' && !a.internal) adresy.add(a.address);
  }
  return adresy;
}

/** V provozu rozhoduje přesná hlavička Host včetně případného nestandardního portu. */
export function jeMobilniHost(host: string, adresy?: Set<string>): boolean {
  if (process.env.NODE_ENV === 'production') return adresaOddeleni() === `https://${host}`;
  if (!mobilniPristup()) return false;
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(host.trim());
  return Boolean(m && (adresy ?? adresyTohotoPocitace()).has(m[1]));
}
