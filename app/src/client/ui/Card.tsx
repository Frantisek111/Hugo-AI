import type { ElementType, HTMLAttributes } from 'react';
import { cn } from './cn';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  as?: ElementType;
  /** vnitřní odsazení: none | md (výchozí) | lg */
  padding?: 'none' | 'md' | 'lg';
  /** jemný stín a zvednutí při najetí – jen pro karty, které se dají otevřít */
  interactive?: boolean;
}

const PAD = { none: '', md: 'p-5', lg: 'p-6 sm:p-8' } as const;

/** Povrch: světlá plocha, 1px rámeček, žádný stín (stín mají jen plovoucí vrstvy). */
export function Card({ as: Tag = 'div', padding = 'md', interactive, className, ...rest }: CardProps) {
  return (
    <Tag
      className={cn(
        'rounded-lg border border-border bg-surface-1',
        PAD[padding],
        interactive && 'transition-colors duration-150 hover:border-border-strong hover:bg-surface-2/60',
        className,
      )}
      {...rest}
    />
  );
}
