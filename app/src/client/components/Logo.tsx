import { Heart } from 'lucide-react';
import { cn } from '../ui';

/** Srdce HUGO v barvě akcentu; jemně tepe (při prefers-reduced-motion stojí). */
export function Logo({ className, tep = true }: { className?: string; tep?: boolean }) {
  return <Heart aria-hidden fill="currentColor" strokeWidth={1.5} className={cn('h-8 w-8 text-accent', tep && 'anim-heartbeat', className)} />;
}
