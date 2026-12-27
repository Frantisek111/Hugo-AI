/** Vyhodnocení a počty zůstanou na serveru. Povolené rady používá i náhled v prohlížeči. */
import { createHash } from 'node:crypto';
import { platnaPolozka, RADY } from '../../shared/rady.js';
import { MIN_ROZHOVORU, type DruhLekce, type Lekce, type SkupinaLekce, type UlozeneHodnoceni } from '../../shared/uceni.js';

export { RADY, platnaVerze, textSablonou } from '../../shared/rady.js';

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
          if (!platnaPolozka({ druh, skupina: sk, text })) continue;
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
