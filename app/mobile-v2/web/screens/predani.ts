/** Souhrn pro předání má tři řádky; prázdné řádky a mezery navíc se zahodí (stejně jako na počítači). */
export function radkySouhrnu(text: string): string[] {
  return text.split(/\r?\n/).map((r) => r.trim()).filter(Boolean);
}
