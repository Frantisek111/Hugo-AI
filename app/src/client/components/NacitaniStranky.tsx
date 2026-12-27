import { lazy, Suspense, useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { useOddeleni } from '../hooks/useOddeleni';

function NacitaniStranky({ zprava }: { zprava: string }) {
  const { oddeleni } = useOddeleni();
  const [pomale, setPomale] = useState(false);
  useEffect(() => {
    const casovac = window.setTimeout(() => setPomale(true), 6000);
    return () => window.clearTimeout(casovac);
  }, []);
  return (
    <div className="space-y-2 py-4">
      <p role="status" className="text-text-muted">{pomale ? 'Načítání trvá déle než obvykle.' : zprava}</p>
      {pomale && (
        <Link to={{ pathname: '/', search: oddeleni ? '?oddeleni=' + encodeURIComponent(oddeleni) : '' }}
          className="inline-flex min-h-11 items-center rounded font-medium text-accent-ink underline underline-offset-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
          Zpět k medvídkům
        </Link>
      )}
    </div>
  );
}

/** Pouze při sestavení seznamu cest. Přivolání, přístup i zámek zůstávají mimo čekající stránku. */
export function priOtevreni(zprava: string, nacist: () => Promise<{ default: ComponentType }>) {
  const Stranka = lazy(nacist);
  return (
    <Suspense fallback={<NacitaniStranky zprava={zprava} />}>
      <Stranka />
    </Suspense>
  );
}
