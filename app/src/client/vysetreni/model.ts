/**
 * Čistá logika režimu vyšetření (bez Reactu): kroky, jejich stav, časová osa, strach před a po, jazyk.
 * Sdílí ji panel u dítěte, štítky na kartě i obrazovka prezentace.
 */
import { JAZYK_POPIS, KROKY_DYCHANI, krokyPro, KROK_POPIS, type Jazyk, type Krok } from '@shared/protokol';
import type { KrokCas } from '@shared/vysetreni';
import type { Tone } from '../ui';

export { KROK_POPIS };

export type StavKroku = 'hotovo' | 'aktualni' | 'dalsi' | 'cekajici';

/** Kroky pro dané vyšetření; bez vyšetření nebo u neznámého kódu nic nenabízet. */
export const krokyVysetreni = (vysetreni: string | null | undefined): readonly Krok[] => krokyPro(vysetreni ?? '');

/** Aktuální krok jen když patří k tomuto vyšetření (medvídek může poslat cokoli). */
export function platnyKrok(kroky: readonly Krok[], faze: string | null | undefined): Krok | null {
  return faze && (kroky as readonly string[]).includes(faze) ? (faze as Krok) : null;
}

/** Který krok je „další“: první, dokud nic neběží, jinak následující; po posledním null. */
export function dalsiKrok(kroky: readonly Krok[], aktualni: Krok | null): Krok | null {
  if (aktualni == null) return kroky[0] ?? null;
  const i = kroky.indexOf(aktualni);
  return i >= 0 && i < kroky.length - 1 ? kroky[i + 1] : null;
}

export function stavKroku(kroky: readonly Krok[], krok: Krok, aktualni: Krok | null): StavKroku {
  const i = kroky.indexOf(krok);
  const a = aktualni == null ? -1 : kroky.indexOf(aktualni);
  if (a >= 0 && i < a) return 'hotovo';
  if (i === a) return aktualni === kroky[kroky.length - 1] ? 'hotovo' : 'aktualni';
  return i === a + 1 ? 'dalsi' : 'cekajici';
}

/** Poslední čas, kdy se krok spustil (časová osa ze serveru je chronologická). */
export function casKroku(osa: readonly KrokCas[], krok: Krok): string | null {
  for (let i = osa.length - 1; i >= 0; i--) if (osa[i].krok === krok) return osa[i].cas;
  return null;
}

const hodiny = new Intl.DateTimeFormat('cs-CZ', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
export function casSekundy(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : hodiny.format(d);
}

/** „Vpich 10:42:15, Hotovo 10:43:02“ */
export function textCasoveOsy(osa: readonly KrokCas[]): string {
  return osa
    .map((k) => ({ k, cas: casSekundy(k.cas) }))
    .filter((x) => x.cas)
    .map((x) => `${KROK_POPIS[x.k.krok]} ${x.cas}`)
    .join(', ');
}

/** Doba od prvního do posledního kroku: „0:47“, jinak null (jediný krok nebo špatné časy). */
export function trvaniOsy(osa: readonly KrokCas[]): string | null {
  if (osa.length < 2) return null;
  const od = new Date(osa[0].cas).getTime();
  const doo = new Date(osa[osa.length - 1].cas).getTime();
  if (Number.isNaN(od) || Number.isNaN(doo) || doo < od) return null;
  const s = Math.round((doo - od) / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Hugo vede dýchání: příznak z medvídka; u starší verze bez příznaku podle kroku. */
export function dychaniBezi(dychani: boolean | undefined, krok: Krok | null): boolean {
  if (dychani != null) return dychani;
  return krok != null && KROKY_DYCHANI.includes(krok);
}

/* ------------------------------------------------------------------ strach */

export type StrachHodnota = number | null | undefined;
export const jeStrach = (h: StrachHodnota): h is number => typeof h === 'number' && Number.isFinite(h);

/** 0 až 1 klid, 2 až 3 napětí, 4 až 5 velký strach. Barva nikdy nenese význam sama: vždy je u ní číslo. */
export function strachTon(h: number): Tone {
  return h <= 1 ? 'ok' : h <= 3 ? 'warn' : 'danger';
}

export interface ZmenaStrachu {
  smer: 'dolu' | 'stejne' | 'nahoru';
  body: number;
  procenta: number | null;
}

export function zmenaStrachu(pred: StrachHodnota, po: StrachHodnota): ZmenaStrachu | null {
  if (!jeStrach(pred) || !jeStrach(po)) return null;
  const body = pred - po;
  return {
    smer: body > 0 ? 'dolu' : body < 0 ? 'nahoru' : 'stejne',
    body: Math.abs(body),
    procenta: pred > 0 ? Math.round((body / pred) * 100) : null,
  };
}

export function bodu(n: number): string {
  return n === 1 ? 'bod' : n >= 2 && n <= 4 ? 'body' : 'bodů';
}

/** Text štítku na kartě: „Strach 4 → 1“, „Strach 4 → …“; null, když nic nevíme. */
export function stitekStrachu(pred: StrachHodnota, po: StrachHodnota): string | null {
  if (!jeStrach(pred) && !jeStrach(po)) return null;
  return `Strach ${jeStrach(pred) ? pred : '?'} → ${jeStrach(po) ? po : '…'}`;
}

/* ------------------------------------------------------------------ jazyk */

const KRATKY_JAZYK: Record<Jazyk, string> = { cs: 'CS', uk: 'UK', en: 'EN', sk: 'SK', auto: 'AUTO' };

/** Kód jazyka pro štítek na kartě; čeština se neoznačuje. */
export function kodJazyka(j: string | null | undefined): string | null {
  if (!j || j === 'cs' || !(j in KRATKY_JAZYK)) return null;
  return KRATKY_JAZYK[j as Jazyk];
}
export const nazevJazyka = (j: string | null | undefined): string => (j && j in JAZYK_POPIS ? JAZYK_POPIS[j as Jazyk] : JAZYK_POPIS.cs);
export const jeJazyk = (j: string | null | undefined): j is Jazyk => Boolean(j && j in JAZYK_POPIS);

/** Odpověď na „co teď medvídek dělá“ ze stavu spojení. */
export function popisCinnosti(stav: string | null | undefined): string {
  switch (stav) {
    case 'mluví': return 'Hugo mluví';
    case 'poslouchá': return 'Hugo poslouchá';
    case 'přemýšlí': return 'Hugo přemýšlí';
    default: return 'Hugo je v klidu';
  }
}
