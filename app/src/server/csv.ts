/** CSV pro Excel: UTF-8 s BOM, středník, CRLF, ochrana proti vložení vzorce. */
function bunka(v: unknown): string {
  if (typeof v === 'number') return String(v); // záporné číslo není vzorec
  let s = v == null ? '' : String(v);
  // Některé tabulkové procesory při importu přeskočí mezery a neviditelné znaky.
  // Ošetříme i široké tvary znamének a původní tabulátory a konce řádků.
  if (/^[\t\r\n]|^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvTabulka(hlavicka: string[], radky: unknown[][]): string {
  return `﻿${[hlavicka, ...radky].map((r) => r.map(bunka).join(';')).join('\r\n')}\r\n`;
}
