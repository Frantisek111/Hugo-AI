import { createHmac, randomBytes } from 'node:crypto';
import type { Settings } from '../../shared/schema.js';
import { produkce } from '../podminky.js';

// Po restartu musí správce zkontrolovat nový stav. Klíč ani hodnoty neopouštějí proces v revizi.
const klic = randomBytes(32);

export function revizeNastaveni(nastaveni: Settings): Record<string, string> {
  return Object.fromEntries(Object.entries(nastaveni).map(([pole, hodnota]) => {
    // Pořadí klíčů v YAML mapě hlasů se může lišit. Pořadí v seznamech naopak zachováme.
    const data = JSON.stringify([pole, hodnota], (_k, v: unknown) =>
      v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, (v as Record<string, unknown>)[k]]))
        : v);
    return [pole, createHmac('sha256', klic).update(data).digest('hex')];
  }));
}

export function souhlasiRevize(nastaveni: Settings, pole: string[], hlavicka: unknown): boolean {
  if (hlavicka === undefined) return !produkce();
  if (typeof hlavicka !== 'string' || !/^[\t\x20-\x7e]+$/.test(hlavicka)) return false;
  // JSON.parse přepíše duplicitní klíče. Názvy sekcí ani hex revize dvojtečku neobsahují.
  if (hlavicka.split(':').length !== pole.length + 1) return false;
  let zadane: unknown;
  try { zadane = JSON.parse(hlavicka); } catch { return false; }
  if (!zadane || typeof zadane !== 'object' || Array.isArray(zadane) || Object.keys(zadane).length !== pole.length) return false;
  const pred = zadane as Record<string, unknown>;
  const aktualni = revizeNastaveni(nastaveni);
  return pole.every((k) => Object.hasOwn(aktualni, k) && Object.hasOwn(pred, k) && pred[k] === aktualni[k]);
}
