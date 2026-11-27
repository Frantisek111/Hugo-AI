import { Route, Routes } from 'react-router-dom';
import { AppHeader } from './components/AppHeader';
import { FileErrorBanner } from './components/FileErrorBanner';
import { ToastProvider } from './ui';
import Prehled from './pages/Prehled';
import Historie from './pages/Historie';
import Nastaveni from './pages/Nastaveni';
import DeviceDetail from './pages/DeviceDetail';
import Upozorneni from './pages/Upozorneni';
import NenalezenaStranka from './pages/NenalezenaStranka';
import DnesScreen from './screens/Dnes/DnesScreen';

export default function App() {
  return (
    <ToastProvider>
      <a
        href="#obsah"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded focus:bg-surface-1 focus:px-4 focus:py-3 focus:font-semibold focus:shadow-float"
      >
        Přeskočit na obsah
      </a>
      <AppHeader />
      <main id="obsah" tabIndex={-1} className="mx-auto flex max-w-page flex-col gap-6 px-4 pb-24 pt-8 sm:px-6 sm:pt-10">
        <FileErrorBanner />
        <Routes>
          <Route path="/" element={<Prehled />} />
          <Route path="/zarizeni/:id/*" element={<DeviceDetail />} />
          <Route path="/historie" element={<Historie />} />
          <Route path="/nastaveni" element={<Nastaveni />} />
          <Route path="/dnes" element={<DnesScreen />} />
          <Route path="/upozorneni" element={<Upozorneni />} />
          <Route path="*" element={<NenalezenaStranka />} />
        </Routes>
      </main>
    </ToastProvider>
  );
}
