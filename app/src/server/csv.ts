/** CSV pro Excel: UTF-8 s BOM, středník, CRLF, ochrana proti vložení vzorce. */
function bunka(v: unknown): string {
  if (typeof v === 'number') return String(v); // záporné číslo není vzorec
  let s = v == null ? '' : String(v);
  // text začínající =, +, -, @, tabulátorem nebo koncem řádku by Excel mohl spustit jako vzorec
  if (/^[=+\-@\t\r\n]/.test(s)) s = `'${s}`;
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function csvTabulka(hlavicka: string[], radky: unknown[][]): string {
  return `﻿${[hlavicka, ...radky].map((r) => r.map(bunka).join(';')).join('\r\n')}\r\n`;
}
