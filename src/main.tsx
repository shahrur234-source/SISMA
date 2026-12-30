import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary';
import './index.css';
import {startAutoUpdateWatcher} from './utils/autoUpdater';
import {syncNativeSafeAreaTop} from './utils/nativePushHelper';
import {installGasFetchBridge} from './utils/sheetsApi';

installGasFetchBridge();

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    let lastSwCheckAt = Date.now();
    const MIN_SW_COOLDOWN_MS = 10 * 60 * 1000;
    const SW_POLL_INTERVAL_MS = 30 * 60 * 1000;
    const checkUpdate = (force = false) => {
      if (document.visibilityState !== 'visible') return;
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
      const now = Date.now();
      if (!force && now - lastSwCheckAt < MIN_SW_COOLDOWN_MS) return;
      lastSwCheckAt = now;
      void registration.update().catch(() => {});
    };
    window.setInterval(() => checkUpdate(true), SW_POLL_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkUpdate();
      }
    });
  },
});

if (import.meta.env.DEV && 'serviceWorker' in navigator) {
  void navigator.serviceWorker
    .getRegistrations()
    .then((regs) =>
      Promise.all(
        regs
          .filter((r) => {
            const url =
              r.active?.scriptURL ||
              r.installing?.scriptURL ||
              r.waiting?.scriptURL ||
              '';
            return url.includes('dev-sw.js');
          })
          .map((r) => r.unregister().catch(() => false))
      )
    )
    .catch(() => {});
}

if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    window.location.reload();
  });
}

startAutoUpdateWatcher();
syncNativeSafeAreaTop();

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>
);
