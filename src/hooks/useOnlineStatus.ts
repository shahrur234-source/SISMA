import { useCallback, useEffect, useState } from 'react';

interface NetworkConnectionLike {
  effectiveType?: string;
  rtt?: number;
  downlink?: number;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getNavigatorConnection(): NetworkConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  return (navigator as Navigator & { connection?: NetworkConnectionLike }).connection;
}

export function isSlowNetworkDetected(): boolean {
  const conn = getNavigatorConnection();
  if (!conn) return false;
  const eff = (conn.effectiveType || '').toLowerCase();
  if (eff === 'slow-2g' || eff === '2g') return true;
  if (typeof conn.rtt === 'number' && conn.rtt >= 1500) return true;
  if (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.35) return true;
  return false;
}

export function useOnlineStatus(): boolean {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return isOnline;
}

export interface NetworkGuardState {
  isOnline: boolean;
  isSlow: boolean;
  probeFailed: boolean;
  isBlocked: boolean;
  checking: boolean;
  recheck: () => Promise<boolean>;
}

export function useNetworkGuard(): NetworkGuardState {
  const isOnline = useOnlineStatus();
  const [isSlow, setIsSlow] = useState<boolean>(() => isSlowNetworkDetected());
  const [probeFailed, setProbeFailed] = useState<boolean>(false);
  const [checking, setChecking] = useState<boolean>(false);

  const recheck = useCallback(async (): Promise<boolean> => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      setProbeFailed(true);
      setIsSlow(isSlowNetworkDetected());
      return false;
    }

    const slowNow = isSlowNetworkDetected();
    setIsSlow(slowNow);
    setChecking(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 4000);
    const startedAt = Date.now();
    try {
      const res = await fetch(`/api/health?_t=${Date.now()}`, {
        method: 'GET',
        cache: 'no-store',
        signal: controller.signal,
      });
      const elapsedMs = Date.now() - startedAt;
      if (!res.ok) {
        setProbeFailed(true);
        return false;
      }
      // If request succeeded quickly, allow entry even if browser's stale Network Information hint lagged
      if (elapsedMs < 2500) {
        setIsSlow(false);
        setProbeFailed(false);
        return true;
      }
      setIsSlow(true);
      setProbeFailed(false);
      return false;
    } catch {
      setProbeFailed(true);
      return false;
    } finally {
      window.clearTimeout(timeoutId);
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    const conn = getNavigatorConnection();
    const handleConnChange = () => {
      const slowNow = isSlowNetworkDetected();
      setIsSlow(slowNow);
      if (slowNow && navigator.onLine) {
        void recheck();
      }
    };
    const handleOnline = () => {
      void recheck();
    };
    const handleOffline = () => {
      setProbeFailed(true);
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible' && (!navigator.onLine || isSlowNetworkDetected())) {
        void recheck();
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);
    conn?.addEventListener?.('change', handleConnChange);

    // Run a single silent connectivity check on mount if navigator flags slow network
    if (isSlowNetworkDetected() && navigator.onLine) {
      void recheck();
    }

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
      conn?.removeEventListener?.('change', handleConnChange);
    };
  }, [recheck]);

  const isBlocked = !isOnline || isSlow || probeFailed;

  return {
    isOnline,
    isSlow,
    probeFailed,
    isBlocked,
    checking,
    recheck,
  };
}
