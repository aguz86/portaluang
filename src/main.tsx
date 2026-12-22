import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';
import { installClientErrorLog } from './utils/clientErrorLog';
installClientErrorLog();
import { initDeviceDetection } from './utils/device';
import { syncSubscriptionPlans } from './utils/subscription';

// After a deploy, an old tab may request a chunk that no longer exists.
// Reload once automatically to pick up the new build.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault();
  const key = 'chunk-reload-at';
  const last = Number(sessionStorage.getItem(key) || 0);
  if (Date.now() - last > 30000) {
    sessionStorage.setItem(key, String(Date.now()));
    window.location.reload();
  }
});

// Auto-detect device sebelum render pertama: layout langsung benar
// di HP/tablet/PC tanpa lompat (data-device-* di <html>).
initDeviceDetection();

// Sync plans globally on app start
syncSubscriptionPlans();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary><App /></ErrorBoundary>
  </StrictMode>,
);
