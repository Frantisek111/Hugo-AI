/** Čisté pomocné funkce obrazovky „Co se Hugo naučil“ (testy v uceniModel.test.ts). */
import { PROCEDURA_POPIS } from '@shared/schema';
import { LEKCE_MAX, MAX_ODRAZEK, type DruhLekce, type Lekce, type SkupinaLekce, type StavUceni } from '@shared/uceni';
import type { Tone } from '../../ui';
import { sklonuj } from '../../lib/format';

export const DRUH_POPIS: Record<DruhLekce, { text: string; tone: Tone }> = {
  fungovalo: { text: 'Co nabídnout', tone: 'info' },
  nefungovalo: { text: 'Čemu se vyhnout', tone: 'warn' },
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

export interface KontrolaRad {
  readonly stav: StavUceni;
  readonly revize: string;
  readonly druh: 'schvalit' | 'odvolat';
  readonly text: string;
}

/** Ověřený stav patří přihlášenému správci. Předáváme ho dál beze změny i při odvolání. */
export function pripravitKontrolu(stav: StavUceni): KontrolaRad | null {
  const druh = akceNavrhu(stav);
  if (!druh || !stav.revize) return null;
  if (druh === 'odvolat') {
    return stav.schvaleno ? { stav, revize: stav.revize, druh, text: stav.schvaleno.text } : null;
  }
  if (stav.navrh === stav.schvaleno?.text || !stav.lekce.some((l) => l.zapnuto) || zkontrolovatNavrh(stav.navrh).chyba) return null;
  return { stav, revize: stav.revize, druh, text: stav.navrh };
}

export function lzePotvrdit(kontrola: KontrolaRad, stav: StavUceni, spravce: boolean): boolean {
  if (!spravce || kontrola.stav !== stav || kontrola.revize !== stav.revize) return false;
  const aktualni = pripravitKontrolu(stav);
  return aktualni?.druh === kontrola.druh && aktualni.text === kontrola.text;
}

export const popisLekce = (text: string) => text === 'řekl nebolí to' ? 'slib, že to nebude bolet' : text;

export function nazevPrepinace(lekce: Lekce): string {
  const skupina = SKUPINY.find((s) => s.id === lekce.skupina)!;
  return skupina.nazev + ' – ' + popisLekce(lekce.text);
}

const body = (n: number) => (n === 0 ? 0 : n).toLocaleString('cs-CZ', {
  minimumFractionDigits: 1, maximumFractionDigits: 1,
}).replace(/^-/, '−') + ' bodu';

/** Rozdíl skóre před a po vyšetření může být i záporný. Chybějící měření nemá hodnotu nula. */
export function popisEfektu({ s, bez }: Lekce['efekt']): string {
  if (s == null) return bez == null
    ? 'Pro porovnání chybí skóre před a po vyšetření.'
    : `Bez postupu ${body(bez)}. Pro srovnání chybí údaje s postupem.`;
  if (bez == null) return `S postupem ${body(s)}. Pro srovnání chybí údaje bez postupu.`;
  return `S postupem ${body(s)}, bez něj ${body(bez)}.`;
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
