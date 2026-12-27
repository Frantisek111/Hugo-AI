/**
 * HUGO Centrum pro Android: mobilní rozhraní pro sestry. Servíruje ho stejné HUGO Centrum (Vite) na adrese /mobile-v2/web/,
 * takže API, přihlášení (cookie) a živá data jsou stejná jako na počítači. Aplikace pro Android ho otevírá
 * místo počítačového rozhraní; v prohlížeči telefonu funguje také.
 */
import { StrictMode, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { HashRouter, NavLink, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { Bell, LayoutList, UserRound } from 'lucide-react';
import { HraniceChyb, Obnova } from '@client/components/Obnova';
import { Brana } from './screens/Brana';
import { Volani } from './screens/Volani';
import OddeleniScreen from './screens/Oddeleni';
import MedvidekScreen from './screens/Medvidek';
import PrepisScreen from './screens/Prepis';
import UpozorneniScreen from './screens/Upozorneni';
import JaScreen from './screens/Ja';
import { useUpozorneni } from './lib/upozorneni';
import { nainstalovatZpet, pouzitTema } from './lib/stav';
import './app.css';

function Taby() {
  const { cekaPocet, privolani } = useUpozorneni();
  return (
    <nav className="tabbar" aria-label="Hlavní navigace">
      <NavLink to="/" end>
        <LayoutList aria-hidden />
        Oddělení
      </NavLink>
      <NavLink to="/upozorneni" aria-label={cekaPocet ? `Upozornění, ${cekaPocet} čeká` : 'Upozornění'}>
        <Bell aria-hidden />
        Upozornění
        {cekaPocet ? <span className="pocet num" data-volani={privolani.length ? '' : undefined} aria-hidden>{cekaPocet}</span> : null}
      </NavLink>
      <NavLink to="/ja">
        <UserRound aria-hidden />
        Já
      </NavLink>
    </nav>
  );
}

/** Systémové Zpět: nejdřív zavřít list, pak o obrazovku zpět, na hlavní obrazovce nechat Android (aplikace jde na pozadí). */
function ZpetAndroidu() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  useEffect(() => {
    nainstalovatZpet(() => {
      if (pathname === '/') return false;
      if (pathname.startsWith('/medvidek/') && window.history.length > 1) navigate(-1);
      else navigate('/', { replace: true });
      return true;
    });
  }, [navigate, pathname]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function Aplikace() {
  const { pathname } = useLocation();
  const sTaby = pathname === '/' || pathname === '/upozorneni' || pathname === '/ja';
  return (
    <div className="app">
      <ZpetAndroidu />
      <Routes>
        <Route path="/" element={<OddeleniScreen />} />
        <Route path="/medvidek/:id" element={<MedvidekScreen />} />
        <Route path="/medvidek/:id/prepis" element={<PrepisScreen />} />
        <Route path="/upozorneni" element={<UpozorneniScreen />} />
        <Route path="/ja" element={<JaScreen />} />
        <Route path="*" element={<OddeleniScreen />} />
      </Routes>
      {sTaby ? <Taby /> : null}
    </div>
  );
}

pouzitTema();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HraniceChyb nahrada={<Obnova celeCentrum mobil />}>
      <HashRouter>
        <Brana nadZamkem={<Volani />}>
          <HraniceChyb nahrada={<Obnova mobil seZamkem />}>
            <Aplikace />
          </HraniceChyb>
        </Brana>
      </HashRouter>
    </HraniceChyb>
  </StrictMode>,
);
