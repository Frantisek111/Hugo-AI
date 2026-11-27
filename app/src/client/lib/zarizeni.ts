/**
 * Odvozený stav zařízení pro rozhraní. Nic se nevymýšlí: jen to, co medvídek skutečně poslal přes WebSocket.
 * Co neznáme, je null a UI ukáže „—“.
 */
import { PROCEDURA_POPIS, type Device, type Snapshot } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { DotTone } from '../ui';
import { relativniCas } from './format';

export type StavKlic = 'online' | 'chyba' | 'offline' | 'neznamy';

export interface PohledZarizeni {
  device: Device;
  spojeni: SpojeniZarizeni | null;
  stav: StavKlic;
  /** české slovo ke stavu, např. „Online, mluví“ */
  stavText: string;
  tone: DotTone;
  /** ISO čas poslední zprávy medvídka, nebo null */
  videnoNaposled: string | null;
  /** medvídek je vydaný dítěti (zadané jméno nebo věk) */
  vydan: boolean;
  /** je právě v rozhovoru */
  vRozhovoru: boolean;
}

const AKTIVITA_TEXT: Record<string, string> = { klid: 'v klidu', 'poslouchá': 'poslouchá', 'přemýšlí': 'přemýšlí', 'mluví': 'mluví' };

export function pohledZarizeni(device: Device, snapshot: Pick<Snapshot, 'spojeni'>): PohledZarizeni {
  const spojeni = snapshot.spojeni?.[device.id] ?? null;
  const vydan = device.CHILD_NAME !== '' || device.CHILD_AGE !== '';

  let stav: StavKlic;
  let stavText: string;
  let tone: DotTone;
  if (!spojeni) {
    stav = 'neznamy';
    stavText = 'Neznámý stav';
    tone = 'offline';
  } else if (!spojeni.pripojeno) {
    stav = 'offline';
    stavText = 'Offline';
    tone = 'offline';
  } else if (spojeni.stav === 'chyba') {
    stav = 'chyba';
    stavText = 'Chyba';
    tone = 'danger';
  } else {
    stav = 'online';
    const akt = spojeni.stav ? AKTIVITA_TEXT[spojeni.stav] : undefined;
    stavText = akt && akt !== 'v klidu' ? `Online, ${akt}` : 'Online';
    tone = 'ok';
  }
  return { device, spojeni, stav, stavText, tone, videnoNaposled: spojeni?.posledni_kontakt ?? null, vydan, vRozhovoru: Boolean(spojeni?.pripojeno && spojeni.v_rozhovoru) };
}

/** „před 12 min“ nebo „—“, když medvídek od startu serveru nic neposlal */
export function videnoText(p: PohledZarizeni, now: number): string {
  if (!p.videnoNaposled) return '—';
  return p.stav === 'online' && Date.now() - new Date(p.videnoNaposled).getTime() < 45_000 ? 'právě teď' : relativniCas(p.videnoNaposled, now);
}

/** „Medvídek je offline 12 min“ nebo „Online“ */
export function stavVeVete(p: PohledZarizeni, now: number): string {
  if (p.stav === 'offline' && p.videnoNaposled) {
    return `Offline, naposledy viděn ${relativniCas(p.videnoNaposled, now)}`;
  }
  return p.stavText;
}

export const vysetreniText = (d: Device) => (d.PROCEDURE ? PROCEDURA_POPIS[d.PROCEDURE] : '—');

export function detiText(d: Device): string {
  if (!d.CHILD_NAME && !d.CHILD_AGE) return '—';
  const vek = d.CHILD_AGE ? `, ${d.CHILD_AGE} ${Number(d.CHILD_AGE) === 1 ? 'rok' : Number(d.CHILD_AGE) >= 2 && Number(d.CHILD_AGE) <= 4 ? 'roky' : 'let'}` : '';
  return `${d.CHILD_NAME || 'Dítě bez jména'}${vek}`;
}

/** Řazení: nejdřív chyba, pak online, pak offline; uvnitř podle názvu */
const PORADI: Record<StavKlic, number> = { chyba: 0, online: 1, offline: 2, neznamy: 3 };
export const porovnatStav = (a: PohledZarizeni, b: PohledZarizeni) => PORADI[a.stav] - PORADI[b.stav] || a.device.nazev.localeCompare(b.device.nazev, 'cs');
