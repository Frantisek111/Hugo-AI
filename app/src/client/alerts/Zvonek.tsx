import { Link } from 'react-router-dom';
import { Bell } from 'lucide-react';
import { cn } from '../ui';
import { useAlerts } from './AlertsProvider';

/** Zvonek v hlavičce: počet nepřevzatých upozornění, odkaz na seznam. Počet je i v popisku pro čtečku. */
export function Zvonek() {
  const { nova, nalehave } = useAlerts();
  const pocet = nova.length;
  const popis = pocet === 0 ? 'Upozornění, žádná nová' : `Upozornění, ${pocet} ${pocet === 1 ? 'nové' : 'nových'}${nalehave.length ? `, z toho ${nalehave.length} naléhavé` : ''}`;
  return (
    <Link
      to="/upozorneni"
      aria-label={popis}
      title={popis}
      className="relative inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-text transition-colors duration-150 hover:bg-surface-2"
    >
      <Bell className="h-5 w-5" aria-hidden />
      {pocet > 0 ? (
        <span
          aria-hidden
          className={cn(
            'absolute right-0.5 top-0.5 inline-flex min-h-5 min-w-5 items-center justify-center rounded-full px-1 text-xs font-bold tabular-nums',
            nalehave.length ? 'bg-danger text-danger-fg' : 'bg-accent text-accent-fg',
          )}
        >
          {pocet > 99 ? '99+' : pocet}
        </span>
      ) : null}
    </Link>
  );
}
