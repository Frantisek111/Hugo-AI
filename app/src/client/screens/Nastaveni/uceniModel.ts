/** Čisté pomocné funkce obrazovky „Co se Hugo naučil“ (testy v uceniModel.test.ts). */
import { PROCEDURA_POPIS } from '@shared/schema';
import { LEKCE_MAX, MAX_ODRAZEK, type DruhLekce, type Lekce, type SkupinaLekce, type StavUceni } from '@shared/uceni';
import type { Tone } from '../../ui';
import { sklonuj } from '../../lib/format';

export const DRUH_POPIS: Record<DruhLekce, { text: string; tone: Tone }> = {
  fungovalo: { text: 'Fungovalo', tone: 'ok' },
  nefungovalo: { text: 'Nefungovalo', tone: 'warn' },
  chyba: { text: 'Chyba Huga', tone: 'danger' },
};

export const SKUPINY: { id: SkupinaLekce; nazev: string }[] = [
  { id: 'odber', nazev: PROCEDURA_POPIS.odber },
  { id: 'ekg', nazev: PROCEDURA_POPIS.ekg },
  { id: 'uzv', nazev: PROCEDURA_POPIS.uzv },
  { id: 'obecne', nazev: 'Obecné' },
];

/** Lekce po skupinách v pevném pořadí; prázdné skupiny vynechá. */
export function seskupitLekce(lekce: readonly Lekce[]): { id: SkupinaLekce; nazev: string; lekce: Lekce[] }[] {
  return SKUPINY.map((s) => ({ ...s, lekce: lekce.filter((l) => l.skupina === s.id) })).filter((s) => s.lekce.length > 0);
}

/** Odrážka = řádek začínající „- “, případně „• “ nebo „* “. */
export function pocetOdrazek(text: string): number {
  return text.split('\n').filter((r) => /^\s*[-•*]\s/.test(r)).length;
}

export interface KontrolaNavrhu {
  znaku: number;
  odrazek: number;
  /** česká věta, proč návrh nejde schválit; null = jde */
  chyba: string | null;
}

export function zkontrolovatNavrh(text: string): KontrolaNavrhu {
  const znaku = text.length;
  const odrazek = pocetOdrazek(text);
  let chyba: string | null = null;
  if (!text.trim()) chyba = 'Návrh je prázdný. Správce může zapnout některou z lekcí.';
  else if (znaku > LEKCE_MAX) chyba = `Návrh je delší než ${LEKCE_MAX} znaků, medvídek by ho nepřijal celý. Obnovte seznam.`;
  else if (odrazek > MAX_ODRAZEK) chyba = `Návrh má víc než ${MAX_ODRAZEK} odrážek. Obnovte seznam.`;
  return { znaku, odrazek, chyba };
}

/** Přepínače jen připraví změnu. Odvolání je samostatné rozhodnutí správce. */
export function akceNavrhu(stav: Pick<StavUceni, 'navrh' | 'schvaleno' | 'lekce'>) {
  if (stav.navrh !== '') return 'schvalit';
  if (stav.schvaleno?.text && stav.lekce.every((l) => !l.zapnuto)) return 'odvolat';
  return null;
}

const desetinne = (n: number) => n.toLocaleString('cs-CZ', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** „pokles strachu s postupem 2,3 bodu, bez něj 1,0 bodu“; když chybí jedna strana, porovnání nedává smysl. */
export function popisEfektu(efekt: Lekce['efekt']): string {
  if (efekt.s == null || efekt.bez == null) return 'pokles strachu zatím nelze porovnat';
  return `pokles strachu s postupem ${desetinne(efekt.s)} bodu, bez něj ${desetinne(efekt.bez)} bodu`;
}

/** „v 1 rozhovoru“, „v 3 rozhovorech“ */
export function vRozhovorech(n: number): string {
  return `v ${n} ${n === 1 ? 'rozhovoru' : 'rozhovorech'}`;
}

/** „Vyhodnoceno 12 rozhovorů, z toho 1 důležitý“ */
export function souhrnHodnoceni(h: StavUceni['hodnoceni']): string {
  if (!h.celkem) return 'Zatím žádný vyhodnocený rozhovor.';
  const zaklad = `Vyhodnoceno ${h.celkem} ${sklonuj(h.celkem, 'rozhovor', 'rozhovory', 'rozhovorů')}`;
  if (!h.dulezite) return `${zaklad}, žádný nebyl označen jako důležitý.`;
  return `${zaklad}, z toho ${h.dulezite} ${sklonuj(h.dulezite, 'důležitý', 'důležité', 'důležitých')}. Důležité rozhovory se pro lekce nikdy nepoužijí.`;
}
