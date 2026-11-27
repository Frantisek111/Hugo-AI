import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router-dom';
import { AppHeader } from './components/AppHeader';
import { FileErrorBanner } from './components/FileErrorBanner';
import { ToastProvider } from './ui';
import { AlertsProvider } from './alerts/AlertsProvider';
import { NalehaveBanner } from './alerts/NalehaveBanner';
import { DomovskaStranka } from './components/DomovskaStranka';
import Historie from './pages/Historie';
import Nastaveni from './pages/Nastaveni';
import UpozorneniScreen from './screens/Upozorneni/UpozorneniScreen';
import NenalezenaStranka from './pages/NenalezenaStranka';
import DnesScreen from './screens/Dnes/DnesScreen';
import DetailScreen from './screens/Detail/DetailScreen';

/** Rám všech stránek: hlavička, banner s chybou souboru a obsah. */
function Shell() {
  return (
    <ToastProvider>
      <AlertsProvider>
      <NalehaveBanner />
      <a
        href="#obsah"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface-1 focus:px-4 focus:py-3 focus:font-semibold focus:shadow-float"
      >
        Přeskočit na obsah
      </a>
      <AppHeader />
      <main id="obsah" tabIndex={-1} className="mx-auto flex max-w-page flex-col gap-6 px-4 pb-24 pt-8 outline-none sm:px-6 sm:pt-10">
        <FileErrorBanner />
        <Outlet />
      </main>
      <ScrollRestoration />
      </AlertsProvider>
    </ToastProvider>
  );
}

/**
 * Datový router (nutný pro useBlocker v detailu). Nové obrazovky přidávejte sem.
 *   /zarizeni/:id/:tab?  – detail, vlastní Codex-2 (screens/Detail)
 *   /dnes                – denní souhrn (screens/Dnes)
 */
export const routes: RouteObject[] = [
  {
    element: <Shell />,
    children: [
      { path: '/', element: <DomovskaStranka /> },
      { path: '/zarizeni/:id/:tab?', element: <DetailScreen /> },
      { path: '/historie', element: <Historie /> },
      { path: '/nastaveni', element: <Nastaveni /> },
      { path: '/dnes', element: <DnesScreen /> },
      { path: '/upozorneni', element: <UpozorneniScreen /> },
      { path: '*', element: <NenalezenaStranka /> },
    ],
  },
];

export const router = createBrowserRouter(routes);
