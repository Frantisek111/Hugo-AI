/**
 * Odvozený stav zařízení pro rozhraní. Nic se nevymýšlí: jen to, co medvídek skutečně poslal přes WebSocket.
 * Co neznáme, je null a UI ukáže „—“.
 */
import { PROCEDURA_POPIS, type Device, type Snapshot } from '@shared/schema';
import type { SpojeniZarizeni } from '@shared/udalosti';
import type { DotTone } from '../ui';

export type StavKlic = 'online' | 'chyba' | 'offline' | 'neznamy';

export interface PohledZarizeni {
  device: Device;
  spojeni: SpojeniZarizeni | null;
  stav: StavKlic;
  /** český popis stavu, např. „Připojený, mluví“ */
  stavText: string;
  tone: DotTone;
  /** ISO čas poslední zprávy medvídka, nebo null */
  videnoNaposled: string | null;
  /** Aktivní návštěvu i zbylé údaje dítěte je nutné před dalším vydáním vymazat vrácením. */
  vydan: boolean;
  /** Lokální pokyn čeká na potvrzení a odpovídající snímek návštěvy. */
  cekaNaPredani?: boolean;
  /** Návštěva ze stejného snímku jako údaje dítěte pro potvrzení vrácení. */
  navstevaId?: string | null;
  /** Ověření přístroje, místa a dítěte při otevření okna pro vrácení. */
  revizeVraceni?: string;
  /** je právě v rozhovoru */
  vRozhovoru: boolean;
}

export const CEKA_NA_POTVRZENI = {
  vydat: 'Čeká na potvrzení vydání',
  vratit: 'Čeká na potvrzení smazání',
  odparovat: 'Čeká na odpárování',
  ota: 'Čeká na nové připojení po příkazu k aktualizaci',
} satisfies Record<NonNullable<SpojeniZarizeni['nepotvrzeno']>, string>;

/** Při změně návštěvy se nesmí formuláře ani rozepsané zprávy přenést na jiné dítě. */
export function klicPredani({ device, navstevaId }: PohledZarizeni): string {
  return JSON.stringify([device.id, device.mac, device.oddeleni, navstevaId, device.CHILD_NAME, device.CHILD_AGE]);
}

function stavPripojeneho(spojeni: SpojeniZarizeni): Pick<PohledZarizeni, 'stavText' | 'tone'> {
  if (spojeni.v_rozhovoru) return { stavText: 'V rozhovoru', tone: 'ok' };
  switch (spojeni.stav) {
    case 'klid': return { stavText: 'Připojený', tone: 'ok' };
    case 'start': return { stavText: 'Spouští se', tone: 'offline' };
    case 'wifi': return { stavText: 'Připojuje se k Wi-Fi', tone: 'offline' };
    case 'poslouchá':
    case 'přemýšlí':
    case 'mluví': return { stavText: `Připojený, ${spojeni.stav}`, tone: 'ok' };
    default: return { stavText: 'Čekám na stav medvídka', tone: 'offline' };
  }
}

export function pohledZarizeni(device: Device, snapshot: Pick<Snapshot, 'spojeni' | 'navstevy' | 'revize_vraceni'>): PohledZarizeni {
  const spojeni = snapshot.spojeni?.[device.id] ?? null;
  const revize = snapshot.revize_vraceni?.[device.id];
  const vydan = Boolean(device.CHILD_NAME || device.CHILD_AGE || device.pamet?.length || device.pas || snapshot.navstevy?.[device.id]);

  let stav: StavKlic;
  let stavText: string;
  let tone: DotTone;
  if (!spojeni && !device.mac) {
    stav = 'neznamy';
    stavText = 'Nespárovaný';
    tone = 'offline';
  } else if (!spojeni?.pripojeno) {
    // Patří sem i spárovaný medvídek, který se od startu serveru neozval.
    stav = 'offline';
    stavText = 'Odpojený';
    tone = 'offline';
  } else if (spojeni.stav === 'chyba') {
    stav = 'chyba';
    stavText = 'Chyba';
    tone = 'danger';
  } else {
    stav = 'online';
    ({ stavText, tone } = stavPripojeneho(spojeni));
  }
  if (spojeni?.nepotvrzeno) {
    stavText = CEKA_NA_POTVRZENI[spojeni.nepotvrzeno];
    tone = 'warn';
  }
  return {
    device, spojeni, stav, stavText, tone, videnoNaposled: spojeni?.posledni_kontakt ?? null, vydan,
    navstevaId: snapshot.navstevy?.[device.id]?.id ?? null,
    revizeVraceni: typeof revize === 'string' && /^[a-f0-9]{64}$/.test(revize) ? revize : undefined,
    vRozhovoru: Boolean(spojeni?.pripojeno && spojeni.v_rozhovoru),
  };
}

/** Spojení s Centrem hlídá obrazovka. Připojený medvídek musí sám potvrdit klid. */
export function lzeVydat(p: PohledZarizeni): boolean {
  return !p.vydan && !p.cekaNaPredani && !p.spojeni?.nepotvrzeno && p.stav === 'online' && p.spojeni?.stav === 'klid' && !p.vRozhovoru;
}

export function probihaRozhovor(p: PohledZarizeni): boolean {
  return p.stav === 'online' && (p.vRozhovoru || ['mluví', 'poslouchá', 'přemýšlí'].includes(p.spojeni?.stav ?? ''));
}

/** Proč se právě nedá použít nepřidělený medvídek. */
export function duvodNedostupnosti(p: PohledZarizeni, pripojeno: boolean): string {
  if (!pripojeno) return 'Čekám na spojení s Centrem';
  if (p.cekaNaPredani) return 'Čeká na potvrzení předání';
  if (p.spojeni?.nepotvrzeno) return CEKA_NA_POTVRZENI[p.spojeni.nepotvrzeno];
  if (p.stav === 'neznamy') return 'Nespárovaný';
  if (p.stav === 'offline') return 'Odpojený';
  if (p.stav === 'chyba') return 'Chyba medvídka';
  if (probihaRozhovor(p)) return 'Probíhá rozhovor';
  if (p.spojeni?.stav === 'start') return 'Medvídek se spouští';
  if (p.spojeni?.stav === 'wifi') return 'Medvídek se připojuje k Wi-Fi';
  return 'Čekám na stav medvídka';
}

const kratce = new Intl.RelativeTimeFormat('cs-CZ', { style: 'short' });

/** „před 12 min“ nebo „—“, když medvídek od startu serveru nic neposlal */
export function videnoText(p: PohledZarizeni, now: number): string {
  if (!p.videnoNaposled) return '—';
  const cas = new Date(p.videnoNaposled).getTime();
  if (Number.isNaN(cas)) return '—';
  // `now` se obnovuje po 30 s, zpráva od medvídka tak může být o chvíli novější
  const s = Math.max(0, Math.round((now - cas) / 1000));
  if (s < 60) return 'právě teď';
  if (s < 3600) return kratce.format(-Math.floor(s / 60), 'minute');
  if (s < 86_400) return kratce.format(-Math.floor(s / 3600), 'hour');
  return kratce.format(-Math.floor(s / 86_400), 'day');
}

/** Poslední kontakt doplníme jen ke známému času odpojeného medvídka. */
export function stavVeVete(p: PohledZarizeni, now: number): string {
  if (p.spojeni?.nepotvrzeno) return p.stavText;
  if (p.stav === 'offline') {
    const kdy = videnoText(p, now);
    if (kdy !== '—') return `Odpojený, naposledy připojen ${kdy}`;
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
