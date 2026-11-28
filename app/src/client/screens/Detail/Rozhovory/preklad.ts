/** Minimum, které přiřazení překladů potřebuje z řádku přepisu (stačí replika nebo cokoli jiného). */
export interface RadekPrepisu {
  typ: string;
  id: string;
  kdo?: string;
  preklad_dite?: string;
}

/**
 * Dítě nemluví česky: český překlad jeho poslední věty přináší až následující replika Maxe (`preklad_dite`).
 * Přiřadí se k nejbližší větě dítěte před ní, aby stál pod originálem. Klíč = id repliky dítěte.
 */
export function prekladyDitete(rows: readonly RadekPrepisu[]): Map<string, string> {
  const mapa = new Map<string, string>();
  let posledniDite: string | null = null;
  for (const e of rows) {
    if (e.typ !== 'replika') continue;
    if (e.kdo === 'dite') posledniDite = e.id;
    else if (e.kdo === 'hugo') {
      const t = e.preklad_dite?.trim();
      if (t && posledniDite && !mapa.has(posledniDite)) mapa.set(posledniDite, t);
      posledniDite = null;
    }
  }
  return mapa;
}
