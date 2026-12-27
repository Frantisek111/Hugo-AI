/** Jediný slovník a přesné znění pro náhled, schválení i obnovu historie. */
import { LEKCE_MAX, MAX_ODRAZEK, type Lekce, type SkupinaLekce } from './uceni.js';

export const RADY = {
  fungovalo: new Map([
    ['počítání nahlas', 'nabídni dítěti společné počítání nahlas'],
    ['počítání nahlas při vpichu', 'nabídni dítěti, že při vpichu budete spolu počítat'],
    ['dívat se jinam', 'zeptej se, jestli se chce dívat jinam'],
    ['pohádka', 'nabídni krátkou pohádku'],
    ['hra na sochu', 'nabídni hru na sochu'],
    ['upozornit předem na studený gel', 'řekni předem, že gel může studit'],
    ['pochvala po vpichu', 'po vpichu dítě pochval'],
    ['nálepky nejdřív medvídkovi', 'nabídni, že si nálepky nejdřív vyzkoušíš ty'],
    ['hledat obrázek na obrazovce', 'nabídni společné hledání obrázku na obrazovce'],
  ]),
  nefungovalo: new Map([
    ['nabídka pohádky ve chvíli, kdy dítě plakalo', 's nabídkou pohádky počkej, až dítě přestane plakat'],
    ['dlouhé vysvětlování', 'vysvětluj vždy jen jeden krok'],
  ]),
  chyba: new Map([
    ['řekl nebolí to', 'neslibuj, že to nebude bolet'],
    ['dvě otázky najednou', 'pokládej vždy jen jednu otázku'],
  ]),
};

// Model může zvolit existující položku u nesprávného vyšetření.
const JEN_PRO = new Map<string, SkupinaLekce>([
  ['počítání nahlas při vpichu', 'odber'],
  ['pochvala po vpichu', 'odber'],
  ['nálepky nejdřív medvídkovi', 'ekg'],
  ['upozornit předem na studený gel', 'uzv'],
  ['hledat obrázek na obrazovce', 'uzv'],
]);

const SKUPINA: Record<SkupinaLekce, string> = { odber: 'Při odběru', ekg: 'Při EKG', uzv: 'Při ultrazvuku', obecne: 'Při vyšetření' };

type Polozka = Pick<Lekce, 'druh' | 'skupina' | 'text'>;

function pokyn(l: Polozka): string | undefined {
  if (!Object.hasOwn(RADY, l.druh) || !Object.hasOwn(SKUPINA, l.skupina)) return;
  const omezeni = JEN_PRO.get(l.text);
  if (omezeni && omezeni !== l.skupina) return;
  return RADY[l.druh].get(l.text);
}

export function platnaPolozka(l: Polozka): boolean {
  return pokyn(l) !== undefined;
}

function veta(l: Lekce): string | undefined {
  const rada = pokyn(l);
  if (rada) return `- ${SKUPINA[l.skupina]} ${rada}.`;
}

export function textSablonou(lekce: Lekce[]): string {
  const radky: string[] = [];
  for (const l of lekce) {
    const radek = l.zapnuto && veta(l);
    if (!radek) continue;
    if (radky.length === MAX_ODRAZEK || [...radky, radek].join('\n').length > LEKCE_MAX) break;
    radky.push(radek);
  }
  return radky.join('\n');
}

/** Po restartu musí mít každý schválený řádek oporu v hodnoceních i v aktuálním slovníku.
 * Přepínače platí až pro další návrh. Dříve schválenou verzi samy o sobě nemění. */
export function platnaVerze(text: string, lekce: Lekce[]): boolean {
  const povolene = new Set(lekce.map(veta));
  const radky = text.split('\n');
  return radky.length <= MAX_ODRAZEK && text.length <= LEKCE_MAX && radky.every((r) => povolene.has(r));
}
