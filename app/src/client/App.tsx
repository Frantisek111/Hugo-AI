import { createBrowserRouter, Outlet, ScrollRestoration, type RouteObject } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { Obnova } from './components/Obnova';
import { PredaniProvider } from './components/PredaniProvider';
import { priOtevreni } from './components/NacitaniStranky';
import { FileErrorBanner } from './components/FileErrorBanner';
import { ToastProvider } from './ui';
import { AlertsProvider } from './alerts/AlertsProvider';
import { PrivolaniOverlay, PrubehPrivolani } from './alerts/PrivolaniOverlay';
import { UcetBrana } from './ucty/UcetBrana';
import { useUcet } from './ucty/ucet';
import { OddeleniProvider } from './hooks/useOddeleni';
import { CekarnaProvider } from './hooks/useCekajiciNavstevy';
import PrehledScreen from './screens/Prehled/PrehledScreen';
import MedvidciScreen from './screens/Medvidci/MedvidciScreen';
import ZarizeniScreen from './screens/Zarizeni/ZarizeniScreen';
import NastaveniLayout from './screens/Nastaveni/NastaveniLayout';
import UpozorneniScreen from './screens/Upozorneni/UpozorneniScreen';
import NenalezenaStranka from './pages/NenalezenaStranka';
import PrezentaceScreen from './screens/Prezentace/PrezentaceScreen';
import { PresmerovatDetail } from './screens/Zarizeni/PresmerovatDetail';
import NavstevyScreen from './screens/Navstevy/NavstevyScreen';

/** Zámek zruší i formuláře, dialogy v portálech a oznámení ze staré relace. */
function useRozsahPristupu() {
  const { uzivatel: u, revizePohledu, zamceno, nedostupny } = useUcet();
  return {
    zamceno,
    pristup: JSON.stringify([revizePohledu, u?.id, u?.role, u?.oddeleni, u?.musi_zmenit_heslo, zamceno, nedostupny]),
  };
}

/** Rám všech stránek: přihlášení, pruh „Jde: …“, levé menu, horní lišta a obsah; nad vším přivolání sestry. */
function Shell() {
  const { zamceno, pristup } = useRozsahPristupu();
  return (
    <ToastProvider pristup={pristup}>
      <UcetBrana>
        <AlertsProvider>
          <OddeleniProvider>
            {/* Přivolání sestry a „Jde: …“ leží mimo #aplikace: zůstanou stisknutelné nad okny i nad zámkem obrazovky. */}
            <PrubehPrivolani key={pristup} />
            <div id="aplikace">
              {!zamceno && (
                <>
                  <a
                    href="#obsah"
                    className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface-1 focus:px-4 focus:py-3 focus:font-medium focus:shadow-float"
                  >
                    Přeskočit na obsah
                  </a>
                  <CekarnaProvider>
                    <PredaniProvider key={pristup}>
                      <AppShell>
                        <FileErrorBanner />
                        <Outlet />
                      </AppShell>
                    </PredaniProvider>
                  </CekarnaProvider>
                </>
              )}
            </div>
            <PrivolaniOverlay />
            <ScrollRestoration />
          </OddeleniProvider>
        </AlertsProvider>
      </UcetBrana>
    </ToastProvider>
  );
}

/**
 * Rám prezentace: přihlášení a upozornění jako jinde, ale bez menu, pruhu „Jde: …“ a celoobrazovkového přivolání.
 * Přivolání kreslí prezentace sama (a na zamčené obrazovce přivolání vrací).
 */
function ShellPrezentace() {
  const { pristup } = useRozsahPristupu();
  return (
    <ToastProvider pristup={pristup}>
      <UcetBrana>
        <AlertsProvider>
          <OddeleniProvider>
            <Outlet />
          </OddeleniProvider>
        </AlertsProvider>
      </UcetBrana>
    </ToastProvider>
  );
}

/** V prezentaci vykresluje přivolání sama stránka. Při její chybě převezme službu běžné okno. */
function ObnovaPrezentace() {
  const { zamceno } = useUcet();
  return (
    <>
      <div id="aplikace">{!zamceno && <Obnova seZamkem />}</div>
      <PrivolaniOverlay />
    </>
  );
}

/**
 * Datový router (nutný pro useBlocker v detailu). Nové obrazovky přidávejte sem.
 *   /                    – Medvídci (karta pro každého medvídka u dítěte: kroky, prosby, vydat, vrátit)
 *   /prehled             – Přehled (nástěnka oddělení, tabulky), při prvním otevření s upozorněním Dnes
 *   /zarizeni            – tabulka zařízení + boční panel (?zarizeni=<id>&tab=<záložka>)
 *   /zarizeni/:id/:tab?  – stará adresa detailu, přesměruje do panelu
 *   /nastaveni           – Obecné; /nastaveni/uzivatele a /nastaveni/zaznam jen pro správce
 */
const stranky: RouteObject[] = [
  { path: '/', element: <MedvidciScreen /> },
  { path: '/prehled', element: <PrehledScreen /> },
  { path: '/zarizeni', element: <ZarizeniScreen /> },
  { path: '/navstevy', element: <NavstevyScreen /> },
  { path: '/rodice', element: priOtevreni('Načítám zápůjčky domů…', () => import('./screens/Rodice/RodiceScreen')) },
  { path: '/zarizeni/:id/:tab?', element: <PresmerovatDetail /> },
  { path: '/historie', element: priOtevreni('Načítám historii změn…', () => import('./pages/Historie')) },
  { path: '/vysledky', element: priOtevreni('Načítám výsledky…', () => import('./screens/Vysledky/VysledkyScreen')) },
  {
    path: '/nastaveni',
    element: <NastaveniLayout />,
    children: [
      { index: true, element: priOtevreni('Načítám obecné nastavení…', () => import('./screens/Nastaveni/NastaveniScreen')) },
      { path: 'uzivatele', element: priOtevreni('Načítám uživatele…', () => import('./screens/Nastaveni/UzivateleScreen')) },
      { path: 'zaznam', element: priOtevreni('Načítám záznam činností…', () => import('./screens/Nastaveni/ZaznamScreen')) },
      { path: 'integrace', element: priOtevreni('Načítám nastavení integrací…', () => import('./screens/Nastaveni/IntegraceScreen')) },
      { path: 'uceni', element: priOtevreni('Načítám naučené postupy…', () => import('./screens/Nastaveni/UceniScreen')) },
      { path: 'hlas', element: priOtevreni('Načítám nastavení hlasu…', () => import('./screens/Nastaveni/HlasScreen')) },
    ],
  },
  { path: '/dnes', element: priOtevreni('Načítám denní přehled…', () => import('./screens/Dnes/DnesScreen')) },
  { path: '/upozorneni', element: <UpozorneniScreen /> },
  { path: '*', element: <NenalezenaStranka /> },
];

export const routes: RouteObject[] = [
  {
    element: <ShellPrezentace />,
    errorElement: <Obnova celeCentrum />,
    children: [{ path: '/prezentace', element: <PrezentaceScreen />, errorElement: <ObnovaPrezentace /> }],
  },
  {
    element: <Shell />,
    errorElement: <Obnova celeCentrum />,
    // Výjimka uvnitř stránky nesmí shodit společný zámek, menu ani přivolání.
    children: [{ errorElement: <Obnova />, children: stranky }],
  },
];

export const router = createBrowserRouter(routes);
