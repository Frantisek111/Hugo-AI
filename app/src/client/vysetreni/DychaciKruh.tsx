import { useEffect, useState } from 'react';
import { cn } from '../ui';

const DELKA_FAZE_MS = 4000;

/** Která půlka dechu právě je; počítá se od chvíle, kdy se kruh objevil, stejně jako animace. */
function useNadech(aktivni: boolean): boolean {
  const [nadech, setNadech] = useState(true);
  useEffect(() => {
    if (!aktivni) return;
    const start = Date.now();
    setNadech(true);
    const t = window.setInterval(() => setNadech((Date.now() - start) % (2 * DELKA_FAZE_MS) < DELKA_FAZE_MS), 200);
    return () => window.clearInterval(t);
  }, [aktivni]);
  return nadech;
}

export interface DychaciKruhProps {
  /** `stav.dychani` z medvídka */
  aktivni: boolean;
  /** m = panel u dítěte, xl = prezentace na projektoru */
  velikost?: 'm' | 'xl';
  className?: string;
}

/** Kruh, který se 4 s zvětšuje a 4 s zmenšuje, když Hugo vede dítě dýcháním. */
export function DychaciKruh({ aktivni, velikost = 'm', className }: DychaciKruhProps) {
  const nadech = useNadech(aktivni);
  if (!aktivni) return null;
  const xl = velikost === 'xl';
  return (
    <figure className={cn('m-0 flex flex-col items-center gap-3', className)}>
      <div className={cn('relative flex items-center justify-center', xl ? 'h-80 w-80' : 'h-44 w-44')}>
        <div aria-hidden className="dychani-kruh absolute inset-0 rounded-full border-2 border-info bg-info/15" />
        {/* text se nehýbe s kruhem a nečte se po každém dechu: čtečce stačí věta níže */}
        <span aria-hidden className={cn('relative font-semibold text-info-ink', xl ? 'text-5xl' : 'text-xl')}>{nadech ? 'Nádech' : 'Výdech'}</span>
      </div>
      <figcaption className={cn('text-center font-medium', xl ? 'text-3xl' : 'text-base')}>
        Hugo vede dýchání
        <span className="sr-only">: nádech čtyři vteřiny, výdech čtyři vteřiny.</span>
      </figcaption>
    </figure>
  );
}
