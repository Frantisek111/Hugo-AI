/** Jen položky z tohoto slovníku smějí vstoupit do lekcí. Věty pro medvídka píše Centrum. */
import { createHash } from 'node:crypto';
import {
  LEKCE_MAX, MAX_ODRAZEK, MIN_ROZHOVORU,
  type DruhLekce, type Lekce, type SkupinaLekce, type UlozeneHodnoceni,
} from '../../shared/uceni.js';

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

export function vybratPolozky(druh: DruhLekce, seznam: string[]): string[] {
  const hodnoty = seznam.map((t) => t.trim().replace(/[.]+$/, ''));
  return [...new Set(hodnoty.filter((t) => RADY[druh].has(t)))];
}

const skupina = (v: string): SkupinaLekce => (v === 'odber' || v === 'ekg' || v === 'uzv' ? v : 'obecne');
const POLE: [DruhLekce, 'fungovalo' | 'nefungovalo' | 'chyby_huga'][] = [['fungovalo', 'fungovalo'], ['nefungovalo', 'nefungovalo'], ['chyba', 'chyby_huga']];
const pokles = (h: UlozeneHodnoceni) => (h.strach_pred !== null && h.strach_po !== null ? h.strach_pred - h.strach_po : null);
const prumer = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);

export function spocitatLekce(hodnoceni: UlozeneHodnoceni[], vypnute: ReadonlySet<string>): Lekce[] {
  const pouzitelna = hodnoceni.filter((h) => !h.dulezite);
  const lekce: Lekce[] = [];
  for (const sk of ['odber', 'ekg', 'uzv', 'obecne'] as const) {
    const vSkupine = pouzitelna.filter((h) => skupina(h.vysetreni) === sk);
    for (const [druh, pole] of POLE) {
      const vyskyt = new Map<string, Set<string>>();
      for (const h of vSkupine) {
        for (const text of vybratPolozky(druh, h[pole])) {
          const omezeni = JEN_PRO.get(text);
          if (omezeni && omezeni !== sk) continue;
          const kde = vyskyt.get(text) ?? new Set<string>();
          kde.add(h.id);
          vyskyt.set(text, kde);
        }
      }
      for (const [text, kde] of vyskyt) {
        if (kde.size < MIN_ROZHOVORU) continue;
        const id = createHash('sha256').update(`${druh}|${sk}|${text}`).digest('hex').slice(0, 12);
        const sNim = vSkupine.filter((h) => kde.has(h.id)).map(pokles).filter((x): x is number => x !== null);
        const bezNej = vSkupine.filter((h) => !kde.has(h.id)).map(pokles).filter((x): x is number => x !== null);
        lekce.push({
          id, druh, skupina: sk, text, pocet_rozhovoru: kde.size,
          efekt: { s: prumer(sNim), bez: prumer(bezNej) }, zapnuto: !vypnute.has(id),
        });
      }
    }
  }
  return lekce.sort((a, b) => b.pocet_rozhovoru - a.pocet_rozhovoru || a.text.localeCompare(b.text, 'cs'));
}

const SKUPINA: Record<SkupinaLekce, string> = { odber: 'Při odběru', ekg: 'Při EKG', uzv: 'Při echu srdíčka', obecne: 'Při vyšetření' };

function veta(l: Lekce): string | undefined {
  const rada = RADY[l.druh].get(l.text);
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
