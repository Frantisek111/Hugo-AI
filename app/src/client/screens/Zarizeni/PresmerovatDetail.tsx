import { Navigate, useLocation, useParams } from 'react-router-dom';

/**
 * Stará adresa /zarizeni/:id/:tab#replika-… (Dnes, Upozornění, záložky v prohlížeči) otevře stejné místo
 * v bočním panelu. Technické záložky tak sestra neobejde stránkou mimo panel.
 */
export function PresmerovatDetail() {
  const { id = '', tab } = useParams();
  const { search, hash } = useLocation();
  const params = new URLSearchParams(search);
  params.set('zarizeni', id);
  if (tab) params.set('tab', tab);
  return <Navigate to={{ pathname: '/zarizeni', search: `?${params.toString()}`, hash }} replace />;
}
