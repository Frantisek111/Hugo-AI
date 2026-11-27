import { LED_POPIS, type LedBarva } from '@shared/schema';
import { cn } from './cn';

const BG: Record<LedBarva, string> = {
  klid: 'bg-led-klid',
  posloucha: 'bg-led-posloucha',
  premysli: 'bg-led-premysli',
  mluvi: 'bg-led-mluvi',
  chyba: 'bg-led-chyba',
  offline: 'bg-led-offline',
};

const RING: Record<LedBarva, string> = {
  klid: 'ring-led-klid/30',
  posloucha: 'ring-led-posloucha/30',
  premysli: 'ring-led-premysli/30',
  mluvi: 'ring-led-mluvi/30',
  chyba: 'ring-led-chyba/30',
  offline: 'ring-led-offline/30',
};

export interface StatusDotProps {
  barva: LedBarva;
  /** velikost bodu v px (výchozí 12) */
  size?: number;
  /** zobrazí vedle bodu slovo (V klidu, Poslouchá …) – barva sama nestačí */
  popisek?: boolean;
  className?: string;
}

/** Bod v barvě LED kruhu medvídka. Bez popisku je jen dekorace (aria-hidden), slovo musí být nablízku. */
export function StatusDot({ barva, size = 12, popisek, className }: StatusDotProps) {
  const dot = (
    <span
      aria-hidden
      className={cn('inline-block shrink-0 rounded-full ring-4', BG[barva], RING[barva], className)}
      style={{ width: size, height: size }}
    />
  );
  if (!popisek) return dot;
  return (
    <span className="inline-flex items-center gap-2.5 font-semibold">
      {dot}
      {LED_POPIS[barva]}
    </span>
  );
}
