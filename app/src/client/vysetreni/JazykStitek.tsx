import { Languages } from 'lucide-react';
import { Badge, cn } from '../ui';
import { kodJazyka, nazevJazyka } from './model';

/** Štítek jazyka dítěte na kartě („UK“). Čeština je výchozí a štítek nemá. */
export function JazykStitek({ jazyk, className }: { jazyk: string | null | undefined; className?: string }) {
  const kod = kodJazyka(jazyk);
  if (!kod) return null;
  return (
    <Badge tone="info" icon={<Languages className="h-3.5 w-3.5" />} className={cn('num', className)} title={`Jazyk dítěte: ${nazevJazyka(jazyk)}`}>
      <span aria-hidden>{kod}</span>
      <span className="sr-only">Jazyk dítěte: {nazevJazyka(jazyk)}</span>
    </Badge>
  );
}
