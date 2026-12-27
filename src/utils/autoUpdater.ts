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

  const MIN_CHECK_COOLDOWN_MS = 10 * 60 * 1000; // 10 menit
  const POLL_INTERVAL_MS = 30 * 60 * 1000; // 30 menit
  let lastCheckAt = Date.now();

  void checkAndApplyAutoUpdate();

  const maybeCheck = (force = false) => {
    const now = Date.now();
    if (!force && now - lastCheckAt < MIN_CHECK_COOLDOWN_MS) return;
    lastCheckAt = now;
    void checkAndApplyAutoUpdate();
  };

  const handleResume = () => {
    if (document.visibilityState === 'visible') {
      maybeCheck();
    }
  };
  const handleOnline = () => {
    maybeCheck(true);
  };

  document.addEventListener('visibilitychange', handleResume);
  window.addEventListener('focus', handleResume);
  window.addEventListener('online', handleOnline);
  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      maybeCheck(true);
    }
  }, POLL_INTERVAL_MS);

  return () => {
    document.removeEventListener('visibilitychange', handleResume);
    window.removeEventListener('focus', handleResume);
    window.removeEventListener('online', handleOnline);
    window.clearInterval(timer);
  };
}
