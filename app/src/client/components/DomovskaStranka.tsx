import { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAlerts } from '../alerts/AlertsProvider';
import { useLive } from '../hooks/useLive';
import Prehled from '../pages/Prehled';

/**
 * Úvodní stránka „/“. Při prvním otevření aplikace se rozhodne jednou: je-li nějaké nové upozornění,
 * otevře se Dnes, jinak Přehled. Nové upozornění, které přijde později, uživatele uprostřed práce
 * nikam nepřesměruje (to dělá červený pruh). Odkaz „Přehled“ z aplikace vždy ukáže Přehled.
 */
export function DomovskaStranka() {
  const { snapshot } = useLive();
  const { nova } = useAlerts();
  const { key } = useLocation();
  const [cil, setCil] = useState<'dnes' | 'prehled' | null>(null);

  // key === 'default' je první načtení stránky; při proklikání uvnitř aplikace je klíč náhodný.
  const prvniNacteni = key === 'default';
  const pripraveno = snapshot != null;
  const jsouNova = nova.length > 0;

  useEffect(() => {
    if (cil != null || !pripraveno) return;
    setCil(prvniNacteni && jsouNova ? 'dnes' : 'prehled');
  }, [cil, pripraveno, prvniNacteni, jsouNova]);

  if (cil == null) return <p role="status" className="py-20 text-center text-text-muted">Načítám…</p>;
  if (cil === 'dnes') return <Navigate to="/dnes" replace />;
  return <Prehled />;
}
