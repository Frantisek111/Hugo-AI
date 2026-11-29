/**
 * Jas LED srdíčka: v aplikaci 0–100 %, v medvídkovi (LED_BRIGHTNESS, config `jas`, PROTOCOL.md) 0–255.
 * Zaokrouhlení je oboustranně stabilní: procenta → jas → procenta vrátí stejné číslo.
 */
export const JAS_MAX = 255;

export const jasNaProcenta = (jas: number): number => Math.round((Math.min(JAS_MAX, Math.max(0, jas)) * 100) / JAS_MAX);

export const procentaNaJas = (p: number): number => Math.round((Math.min(100, Math.max(0, p)) * JAS_MAX) / 100);
