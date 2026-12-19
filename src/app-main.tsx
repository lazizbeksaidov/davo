import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { lazy, Suspense } from 'react';
import App from './App';
import { ErrorBoundary } from './components/ErrorBoundary';
import { StoreProvider } from './store';
import './styles.css';

const Admin = lazy(() => import('./pages/Admin'));
const Terms = lazy(() => import('./pages/Terms'));

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* Uchala ildiz ham shu to'siq ichida: ekran yiqilsa yoki admin/shartlar bo'lagi yuklanmasa, oq ekran o'rniga «Qayta yuklash» chiqadi */}
    <ErrorBoundary>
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
    </ErrorBoundary>
  </StrictMode>,
);
