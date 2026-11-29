/**
 * FÁZE 10b: lekce z mnoha hodnocení. Položka (fungovalo / nefungovalo / chyby_huga) je lekcí, až když se objeví aspoň
 * v MIN_ROZHOVORU rozhovorech; podobné formulace se slučují. Efekt = průměrný pokles strachu s položkou vs. bez ní
 * (ve stejné skupině vyšetření). Id lekce je stabilní (z druhu, skupiny a kanonického textu), takže zapnutí a ruční úpravy
 * přežijí přepočet.
 */
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import {
  LEKCE_MAX, MAX_ODRAZEK, MIN_ROZHOVORU,
  type DruhLekce, type Lekce, type SkupinaLekce, type UlozeneHodnoceni,
} from '../../shared/uceni.js';
import { podobnostPopisu, PRAH_PODOBNOSTI } from '../alerts/engine.js';

const skupina = (v: string): SkupinaLekce => (v === 'odber' || v === 'ekg' || v === 'uzv' ? v : 'obecne');
const POLE: [DruhLekce, 'fungovalo' | 'nefungovalo' | 'chyby_huga'][] = [['fungovalo', 'fungovalo'], ['nefungovalo', 'nefungovalo'], ['chyba', 'chyby_huga']];
const pokles = (h: UlozeneHodnoceni) => (h.strach_pred !== null && h.strach_po !== null ? h.strach_pred - h.strach_po : null);
const prumer = (l: number[]) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);

/** přepočet lekcí; `stare` drží zapnutí a ruční úpravy podle id */
export function spocitatLekce(hodnoceni: UlozeneHodnoceni[], stare: Map<string, Pick<Lekce, 'zapnuto' | 'upraveno' | 'text'>>): Lekce[] {
  const pouzitelna = hodnoceni.filter((h) => !h.dulezite);
  const lekce: Lekce[] = [];
  for (const sk of ['odber', 'ekg', 'uzv', 'obecne'] as SkupinaLekce[]) {
    const vSkupine = pouzitelna.filter((h) => skupina(h.vysetreni) === sk);
    for (const [druh, pole] of POLE) {
      // shluky podobných formulací: [kanonický text, množina id hodnocení]
      const shluky: { text: string; kde: Set<string> }[] = [];
      for (const h of vSkupine) {
        for (const polozka of h[pole]) {
          const s = shluky.find((x) => podobnostPopisu(x.text, polozka) >= PRAH_PODOBNOSTI);
          if (s) s.kde.add(h.id);
          else shluky.push({ text: polozka, kde: new Set([h.id]) });
        }
      }
      for (const s of shluky) {
        if (s.kde.size < MIN_ROZHOVORU) continue;
        const id = createHash('sha256').update(`${druh}|${sk}|${s.text.toLowerCase()}`).digest('hex').slice(0, 12);
        const sNim = vSkupine.filter((h) => s.kde.has(h.id)).map(pokles).filter((x): x is number => x !== null);
        const bezNej = vSkupine.filter((h) => !s.kde.has(h.id)).map(pokles).filter((x): x is number => x !== null);
        const st = stare.get(id);
        lekce.push({
          id, druh, skupina: sk, text: st?.upraveno ? st.text : s.text, pocet_rozhovoru: s.kde.size,
          efekt: { s: prumer(sNim), bez: prumer(bezNej) }, zapnuto: st?.zapnuto ?? true, upraveno: st?.upraveno ?? false,
        });
      }
    }
  }
  return lekce.sort((a, b) => b.pocet_rozhovoru - a.pocet_rozhovoru || a.text.localeCompare(b.text));
}

const SKUPINA: Record<SkupinaLekce, string> = { odber: 'U odběru', ekg: 'U EKG', uzv: 'U echa srdíčka', obecne: 'Obecně' };

/** šablona bez AI (druhá osoba, nejvýš 12 odrážek, ≤ 1800 znaků) */
export function textSablonou(lekce: Lekce[]): string {
  const radky = lekce.filter((l) => l.zapnuto).slice(0, MAX_ODRAZEK).map((l) => {
    const co = l.text.replace(/[.]+$/, '');
    if (l.druh === 'fungovalo') return `- ${SKUPINA[l.skupina]} děti uklidní: ${co}.`;
    if (l.druh === 'nefungovalo') return `- ${SKUPINA[l.skupina]} nepomáhá: ${co}.`;
    return `- Vyhni se: ${co}.`;
  });
  return zkratitLekce(radky.join('\n'));
}

export function zkratitLekce(text: string): string {
  if (text.length <= LEKCE_MAX) return text;
  const radky = text.split('\n');
  while (radky.join('\n').length > LEKCE_MAX && radky.length > 1) radky.pop();
  return radky.join('\n').slice(0, LEKCE_MAX);
}

type Klient = { messages: { create(p: unknown): Promise<{ content: { type: string; text?: string }[] }> } };
const require = createRequire(import.meta.url);

/** Claude napíše text pro Huga (druhá osoba, stabilní: nezměněné lekce převezme z minulé verze); bez klíče šablona */
export async function navrhnoutText(lekce: Lekce[], minula: string | null, apiKey: string, klient?: Klient): Promise<string> {
  const zapnute = lekce.filter((l) => l.zapnuto);
  if (!zapnute.length) return '';
  if (!apiKey && !klient) return textSablonou(lekce);
  try {
    const k = klient ?? (() => {
      const { default: Anthropic } = require('@anthropic-ai/sdk') as { default: new (o: Record<string, unknown>) => Klient };
      return new Anthropic({ apiKey, maxRetries: 1, timeout: 30_000, logLevel: 'off' });
    })();
    const r = await k.messages.create({
      model: 'claude-sonnet-5-5', max_tokens: 900,
      system: `Píšeš krátké rady pro mluvícího medvídka Huga, který uklidňuje děti při vyšetření. Napiš nejvýš ${MAX_ODRAZEK} odrážek začínajících „- “, česky, ve druhé osobě („Při vpichu počítej nahlas…“), každá jedna krátká věta, bez jmen a citací, celkem nejvýš ${LEKCE_MAX} znaků. Rady, které jsou už v minulé verzi a nezměnily se, převezmi doslova. Jen text odrážek.`,
      messages: [{ role: 'user', content: JSON.stringify({ minula_verze: minula ?? '', lekce: zapnute.map((l) => ({ druh: l.druh, vysetreni: l.skupina, text: l.text, rozhovoru: l.pocet_rozhovoru, efekt: l.efekt })) }) }],
    });
    const text = r.content.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('').trim();
    const odrazky = text.split('\n').map((x) => x.trim()).filter((x) => x.startsWith('- ')).slice(0, MAX_ODRAZEK);
    return odrazky.length ? zkratitLekce(odrazky.join('\n')) : textSablonou(lekce);
  } catch {
    return textSablonou(lekce);
  }
}
