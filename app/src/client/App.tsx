import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { FileErrorBanner } from './components/FileErrorBanner';
import { ToastProvider } from './ui';
import { AlertsProvider } from './alerts/AlertsProvider';
import { NalehaveBanner } from './alerts/NalehaveBanner';
import { OddeleniProvider } from './hooks/useOddeleni';
import PrehledScreen from './screens/Prehled/PrehledScreen';
import ZarizeniScreen from './screens/Zarizeni/ZarizeniScreen';
import Historie from './pages/Historie';
import NastaveniScreen from './screens/Nastaveni/NastaveniScreen';
import UpozorneniScreen from './screens/Upozorneni/UpozorneniScreen';
import NenalezenaStranka from './pages/NenalezenaStranka';
import DnesScreen from './screens/Dnes/DnesScreen';
import { PresmerovatDetail } from './screens/Zarizeni/PresmerovatDetail';

/** Rám všech stránek: červený pruh naléhavých upozornění, levé menu, horní lišta a obsah. */
function Shell() {
  return (
    <ToastProvider>
      <AlertsProvider>
        <OddeleniProvider>
          <NalehaveBanner />
          {/* Okna zablokují jen tento kontejner (inert); červený pruh nahoře zůstává stisknutelný. */}
          <div id="aplikace">
          <a
            href="#obsah"
            className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface-1 focus:px-4 focus:py-3 focus:font-medium focus:shadow-float"
          >
            Přeskočit na obsah
          </a>
          <AppShell>
            <FileErrorBanner />
            <Outlet />
          </AppShell>
          </div>
          <ScrollRestoration />
        </OddeleniProvider>
      </AlertsProvider>
    </ToastProvider>
  );
}

/**
 * Datový router (nutný pro useBlocker v detailu). Nové obrazovky přidávejte sem.
 *   /                    – Přehled (nástěnka oddělení), při prvním otevření s upozorněním Dnes
 *   /zarizeni            – tabulka zařízení + boční panel (?zarizeni=<id>&tab=<záložka>)
 *   /zarizeni/:id/:tab?  – stará adresa detailu, přesměruje do panelu
 */
export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { path: '/', element: <PrehledScreen /> },
      { path: '/zarizeni', element: <ZarizeniScreen /> },
      { path: '/zarizeni/:id/:tab?', element: <PresmerovatDetail /> },
      { path: '/historie', element: <Historie /> },
      { path: '/nastaveni', element: <NastaveniScreen /> },
      { path: '/dnes', element: <DnesScreen /> },
      { path: '/upozorneni', element: <UpozorneniScreen /> },
      { path: '*', element: <NenalezenaStranka /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
