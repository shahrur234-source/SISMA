import { clearNativeWebCache } from './nativePushHelper';

const RELOAD_GUARD_KEY = 'sisma_ota_reloaded_for';
let updatingNow = false;

async function purgeStaticCaches(): Promise<void> {
  try {
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k).catch(() => false)));
    }
  } catch {
    // ignore CacheStorage restrictions
  }

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.update().catch(() => undefined)));
    }
  } catch {
    // ignore SW update error
  }

  await clearNativeWebCache();
}

export async function checkAndApplyAutoUpdate(): Promise<void> {
  if (typeof window === 'undefined' || updatingNow) return;
  const currentBuild = typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : 'dev';
  if (!currentBuild || currentBuild === 'dev') return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

  try {
    const res = await fetch(`/version.json?t=${Date.now()}`, {
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    });
    if (!res.ok) return;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return;

    const payload = (await res.json()) as { buildId?: unknown };
    const remoteBuild = typeof payload?.buildId === 'string' ? payload.buildId.trim() : '';
    if (!remoteBuild || remoteBuild === 'dev' || remoteBuild === currentBuild) {
      return;
    }

    try {
      if (window.sessionStorage.getItem(RELOAD_GUARD_KEY) === remoteBuild) {
        return;
      }
      window.sessionStorage.setItem(RELOAD_GUARD_KEY, remoteBuild);
    } catch {
      // ignore sessionStorage error
    }

    updatingNow = true;
    await purgeStaticCaches();
    window.location.reload();
  } catch {
    // Ignore transient offline / network errors
  }
}

export function startAutoUpdateWatcher(): () => void {
  if (typeof window === 'undefined') return () => {};

  void checkAndApplyAutoUpdate();

  const handleResume = () => {
    if (document.visibilityState === 'visible') {
      void checkAndApplyAutoUpdate();
    }
  };
  const handleOnlineOrFocus = () => {
    void checkAndApplyAutoUpdate();
  };

  document.addEventListener('visibilitychange', handleResume);
  window.addEventListener('focus', handleOnlineOrFocus);
  window.addEventListener('online', handleOnlineOrFocus);
  const timer = window.setInterval(() => {
    void checkAndApplyAutoUpdate();
  }, 45_000);

  return () => {
    document.removeEventListener('visibilitychange', handleResume);
    window.removeEventListener('focus', handleOnlineOrFocus);
    window.removeEventListener('online', handleOnlineOrFocus);
    window.clearInterval(timer);
  };
}
