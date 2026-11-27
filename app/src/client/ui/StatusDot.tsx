import { LED_POPIS, type LedBarva } from '@shared/schema';
import { cn } from './cn';

/** Stav zařízení nebo závažnost: barva nese význam, vždy ji doprovází slovo. */
export type DotTone = 'ok' | 'offline' | 'danger' | 'warn' | 'info';

const BG: Record<LedBarva, string> = {
  klid: 'bg-led-klid',
  posloucha: 'bg-led-posloucha',
  premysli: 'bg-led-premysli',
  mluvi: 'bg-led-mluvi',
  chyba: 'bg-led-chyba',
  offline: 'bg-led-offline',
};

const TONE_BG: Record<DotTone, string> = {
  ok: 'bg-ok',
  offline: 'bg-led-offline',
  danger: 'bg-danger',
  warn: 'bg-warn',
  info: 'bg-info',
};

export interface StatusDotProps {
  /** barva LED medvídka (stará varianta); zelená pro všechny aktivní stavy, červená chyba, šedá offline */
  barva?: LedBarva;
  /** obecný tón, má přednost před `barva` */
  tone?: DotTone;
  /** velikost čtverečku v px (výchozí 8) */
  size?: number;
  /** vlastní text vedle bodu; s `barva` bez textu se použije LED_POPIS, když je `popisek` zapnutý */
  text?: string;
  popisek?: boolean;
  className?: string;
}

/**
 * Malý čtvereček + text (ne pilulka). Bez textu je jen dekorace (aria-hidden) a slovo musí být nablízku.
 */
export function StatusDot({ barva, tone, size = 8, text, popisek, className }: StatusDotProps) {
  const bg = tone ? TONE_BG[tone] : BG[barva ?? 'offline'];
  const dot = <span aria-hidden className={cn('inline-block shrink-0 rounded-[2px]', bg, className)} style={{ width: size, height: size }} />;
  const label = text ?? (popisek && barva ? LED_POPIS[barva] : undefined);
  if (!label) return dot;
  return (
    <span className="inline-flex items-center gap-2 font-medium">
      {dot}
      {label}
    </span>
  );
}
