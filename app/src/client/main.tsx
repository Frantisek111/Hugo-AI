import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router-dom';
import { router } from './App';
import { HraniceChyb, Obnova } from './components/Obnova';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/800.css'; // slovo „max“ ve značce
import './styles/tokens.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <HraniceChyb nahrada={<Obnova celeCentrum />}>
      <RouterProvider router={router} />
    </HraniceChyb>
  </StrictMode>,
);
