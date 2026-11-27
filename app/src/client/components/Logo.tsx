import { Heart } from 'lucide-react';
import { cn } from '../ui';

/** Srdce HUGO: jediné místo v aplikaci, kde se používá korálová. */
export function Logo({ className }: { className?: string }) {
  return <Heart aria-hidden fill="currentColor" strokeWidth={1.5} className={cn('h-6 w-6 text-coral', className)} />;
}
