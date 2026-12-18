import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import App from './App';
import { StoreProvider } from './store';
import './styles.css';

const Admin = lazy(() => import('./pages/Admin'));
const Terms = lazy(() => import('./pages/Terms'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {location.pathname.startsWith('/admin') ? (
      <Suspense fallback={null}>
        <Admin />
      </Suspense>
    ) : location.pathname.startsWith('/shartlar') ? (
      <Suspense fallback={null}>
        <Terms />
      </Suspense>
    ) : (
      <StoreProvider>
        <App />
      </StoreProvider>
    )}
  </StrictMode>,
);
