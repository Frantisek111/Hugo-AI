/** Čistá logika obrazovky Zařízení (bez Reactu), testuje ji model.test.ts. */
import { ZIVA_POLE } from '@shared/protokol';
import type { DevicePatch } from '@shared/schema';
import type { PrikazVysledek } from '@shared/udalosti';
import { detiText, lzeVydat, probihaRozhovor, vysetreniText, type PohledZarizeni } from '../../lib/zarizeni';

export const ODLOZENO = 'Uloženo, medvídek to dostane po připojení.';
const NEPOTVRZENO = 'Medvídek příkaz nepotvrdil.';

export interface Vyhodnoceni {
  /** true = akce platí (potvrzená, nebo uložená a odložená) */
  hotovo: boolean;
  tone: 'ok' | 'info' | 'danger';
  text: string;
}

/** Jen uložené předání může čekat na potvrzení medvídka. Český pokyn vybere API podle akce. */
export function vyhodnotit(r: PrikazVysledek, uspech: string): Vyhodnoceni {
  if (r.ok !== true) return { hotovo: false, tone: 'danger', text: r.zprava || NEPOTVRZENO };
  if (r.odlozeno === true) return { hotovo: true, tone: 'info', text: r.zprava || ODLOZENO };
  return { hotovo: true, tone: 'ok', text: uspech };
}

export const FILTRY_STAVU = [
  { value: 'online', label: 'Připojený' },
  { value: 'v_rozhovoru', label: 'V rozhovoru' },
  { value: 'offline', label: 'Bez připojení' },
  { value: 'chyba', label: 'Chyba' },
  { value: 'volny', label: 'Volní, bez dítěte' },
  { value: 'vydany', label: 'U dítěte' },
];

export function odpovidaStavu(p: PohledZarizeni, filtr: string, pripojeno = true): boolean {
  switch (filtr) {
    case 'online': return p.stav === 'online';
    case 'v_rozhovoru': return probihaRozhovor(p);
    // medvídek, který se od startu serveru neozval, je pro sestru také nedostupný
    case 'offline': return p.stav === 'offline' || p.stav === 'neznamy';
    case 'chyba': return p.stav === 'chyba';
    case 'volny': return pripojeno && lzeVydat(p);
    case 'vydany': return p.vydan;
    default: return true;
  }
}

export function bezDiakritiky(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/** Každé slovo dotazu musí být v některém z údajů, které sestra v řádku vidí. */
export function odpovidaHledani(p: PohledZarizeni, dotaz: string): boolean {
  const slova = bezDiakritiky(dotaz).split(/\s+/).filter(Boolean);
  if (slova.length === 0) return true;
  const d = p.device;
  const text = bezDiakritiky([d.nazev, d.id, d.umisteni, d.oddeleni, detiText(d), p.vydan ? vysetreniText(d) : ''].join(' '));
  return slova.every((s) => text.includes(s));
}

export const KROK_HLASITOSTI = 10;
export const omezitHlasitost = (n: number) => Math.max(0, Math.min(100, n));

export { duvodBezAktualizace } from '../../lib/firmware';

/** true, když změna obsahuje pole, které server posílá do běžícího medvídka */
export function jdeDoMedvidka(patch: DevicePatch): boolean {
  return ZIVA_POLE.some((k) => k in patch);
}
