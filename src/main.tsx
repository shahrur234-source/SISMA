import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary';
import './index.css';
import {startAutoUpdateWatcher} from './utils/autoUpdater';
import {syncNativeSafeAreaTop} from './utils/nativePushHelper';

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    const checkUpdate = () => {
      void registration.update().catch(() => {});
    };
    window.setInterval(checkUpdate, 60 * 1000);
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
