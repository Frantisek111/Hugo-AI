import { Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useRole } from '../../hooks/useRole';

/** adresa panelu medvídka rovnou na záložce „Nastavení medvídka“ */
export const odkazNastaveni = (id: string) => `/zarizeni?zarizeni=${encodeURIComponent(id)}&tab=nastaveni`;

/** Malé ⚙ u medvídka: otevře jeho nastavení. Jen správce (sestra nastavení medvídka nemění). */
export function NastaveniOdkaz({ id, nazev }: { id: string; nazev: string }) {
  const { spravce } = useRole();
  if (!spravce) return null;
  return (
    <Link
      to={odkazNastaveni(id)}
      title="Nastavení medvídka"
      aria-label={`Nastavení: ${nazev}`}
      className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded text-text-muted transition-colors duration-150 hover:bg-surface-2 hover:text-text focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--accent))]"
    >
      <Settings className="h-5 w-5" aria-hidden />
    </Link>
  );
}
