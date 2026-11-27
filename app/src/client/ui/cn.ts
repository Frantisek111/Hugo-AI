/** Spojí názvy tříd, přeskočí nepravdivé hodnoty. */
export function cn(...parts: (string | false | null | undefined)[]): string {
  return parts.filter(Boolean).join(' ');
}
