import { useCallback, useEffect, useState } from 'react';

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

async function parseJsonSafe<T>(res: Response): Promise<T | null> {
  const text = await res.text();
  if (!text) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

export interface AdminAuthStatus {
  configured: boolean;
  claimed: boolean;
  needsSetup: boolean;
  authenticated: boolean;
}

export function usePushNotifications(userLabel?: string) {
  const isSupported =
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window;

  const isIOS =
    typeof window !== 'undefined' &&
    (/iphone|ipad|ipod/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  const isStandalone =
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches ||
      (window.navigator as unknown as { standalone?: boolean }).standalone === true);

  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default'
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [subscriberCount, setSubscriberCount] = useState<number>(0);
  const [vapidConfigured, setVapidConfigured] = useState<boolean>(true);
  const [loading, setLoading] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  // Admin broadcast token is kept strictly in React memory (never localStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [adminStatus, setAdminStatus] = useState<AdminAuthStatus>({
    configured: false,
    claimed: false,
    needsSetup: true,
    authenticated: false,
  });

  const refreshState = useCallback(async () => {
    try {
      const keyRes = await fetch('/api/push/public-key');
      if (keyRes.ok) {
        const keyJson = await parseJsonSafe<{
          publicKey?: string;
          vapidConfigured?: boolean;
          subscriberCount?: number;
        }>(keyRes);
        if (keyJson && typeof keyJson.subscriberCount === 'number') {
          setSubscriberCount(keyJson.subscriberCount);
        }
        if (keyJson && typeof keyJson.vapidConfigured === 'boolean') {
          setVapidConfigured(keyJson.vapidConfigured);
        }
      }
    } catch {
      // Offline or server not reachable yet
    }

    if (isSupported) {
      setPermission(Notification.permission);
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg) {
          const existing = await reg.pushManager.getSubscription();
          if (existing) {
            setIsSubscribed(true);
            setEndpoint(existing.endpoint);
          } else {
            setIsSubscribed(false);
            setEndpoint(null);
          }
        }
      } catch {
        // Ignore service worker lookup issues in restricted contexts
      }
    }
  }, [isSupported]);

  const refreshAdminStatus = useCallback(async (tokenOverride?: string | null) => {
    const activeToken = tokenOverride !== undefined ? tokenOverride : adminToken;
    try {
      const res = await fetch('/api/push/admin/status', {
        headers: activeToken ? { Authorization: `Bearer ${activeToken}` } : {},
      });
      if (!res.ok) return;
      const json = await parseJsonSafe<AdminAuthStatus & { subscriberCount?: number }>(res);
      if (!json) return;
      setAdminStatus({
        configured: Boolean(json.configured),
        claimed: Boolean(json.claimed),
        needsSetup: Boolean(json.needsSetup),
        authenticated: Boolean(json.authenticated),
      });
      if (typeof json.subscriberCount === 'number') {
        setSubscriberCount(json.subscriberCount);
      }
      if (!json.authenticated && activeToken) {
        setAdminToken(null);
      }
    } catch {
      // Ignore offline errors
    }
  }, [adminToken]);

  useEffect(() => {
    void refreshState();
    void refreshAdminStatus();
  }, [refreshState, refreshAdminStatus]);

  const ensureServiceWorkerReady = async (): Promise<ServiceWorkerRegistration> => {
    const existing = await navigator.serviceWorker.getRegistration();
    if (existing) {
      return navigator.serviceWorker.ready;
    }
    await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    return navigator.serviceWorker.ready;
  };

  const subscribe = async () => {
    if (!isSupported) {
      setStatusMessage({
        type: 'error',
        text: isIOS && !isStandalone
          ? 'Di iPhone/iPad, pasang aplikasi ke Layar Utama lewat Safari terlebih dahulu untuk mengaktifkan notifikasi.'
          : 'Browser ini belum mendukung notifikasi push latar belakang.',
      });
      return;
    }

    setLoading(true);
    setStatusMessage(null);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== 'granted') {
        setStatusMessage({
          type: 'error',
          text:
            perm === 'denied'
              ? 'Izin notifikasi diblokir. Aktifkan izin notifikasi melalui pengaturan browser HP Anda.'
              : 'Izin notifikasi belum disetujui.',
        });
        return;
      }

      const keyRes = await fetch('/api/push/public-key');
      const keyData = await parseJsonSafe<{ publicKey?: string; error?: string }>(keyRes);
      if (!keyRes.ok || !keyData?.publicKey) {
        throw new Error(
          keyData?.error || 'Server notifikasi tidak dapat dijangkau. Coba muat ulang halaman.'
        );
      }
      const { publicKey } = keyData;

      const reg = await ensureServiceWorkerReady();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey),
        });
      }

      const saveRes = await fetch('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          subscription: sub.toJSON(),
          label: userLabel?.slice(0, 60),
        }),
      });

      const saveJson = await parseJsonSafe<{
        ok?: boolean;
        error?: string;
        subscriberCount?: number;
      }>(saveRes);
      if (!saveRes.ok || !saveJson) {
        throw new Error(saveJson?.error || 'Gagal menyimpan langganan notifikasi ke server.');
      }

      setIsSubscribed(true);
      setEndpoint(sub.endpoint);
      if (typeof saveJson.subscriberCount === 'number') {
        setSubscriberCount(saveJson.subscriberCount);
      }
      setStatusMessage({
        type: 'success',
        text: 'Notifikasi latar belakang aktif untuk perangkat ini.',
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text:
          err instanceof Error
            ? err.message
            : 'Tidak dapat mengaktifkan notifikasi saat ini.',
      });
    } finally {
      setLoading(false);
    }
  };

  const unsubscribe = async () => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = reg ? await reg.pushManager.getSubscription() : null;
      const targetEndpoint = sub?.endpoint || endpoint;

      if (sub) {
        await sub.unsubscribe();
      }
      if (targetEndpoint) {
        const res = await fetch('/api/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: targetEndpoint }),
        });
        if (res.ok) {
          const json = await parseJsonSafe<{ subscriberCount?: number }>(res);
          if (json && typeof json.subscriberCount === 'number') {
            setSubscriberCount(json.subscriberCount);
          }
        }
      }

      setIsSubscribed(false);
      setEndpoint(null);
      setStatusMessage({
        type: 'info',
        text: 'Notifikasi latar belakang dinonaktifkan di perangkat ini.',
      });
    } catch {
      setStatusMessage({
        type: 'error',
        text: 'Gagal menonaktifkan notifikasi.',
      });
    } finally {
      setLoading(false);
    }
  };

  const sendTestPush = async () => {
    if (!endpoint) {
      setStatusMessage({
        type: 'error',
        text: 'Aktifkan notifikasi terlebih dahulu sebelum mengirim uji coba.',
      });
      return;
    }
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/push/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpoint }),
      });
      const json = await parseJsonSafe<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !json) {
        if (res.status === 410 || res.status === 404) {
          setIsSubscribed(false);
          setEndpoint(null);
        }
        throw new Error(json?.error || 'Server notifikasi tidak dapat dijangkau.');
      }
      setStatusMessage({
        type: 'success',
        text: 'Uji notifikasi telah dikirim ke perangkat ini.',
      });
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim uji notifikasi.',
      });
    } finally {
      setLoading(false);
    }
  };

  const authenticateAdmin = async (passcode: string, isClaim: boolean) => {
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch(isClaim ? '/api/push/admin/claim' : '/api/push/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode }),
      });
      const json = await parseJsonSafe<{ ok?: boolean; token?: string; error?: string }>(res);
      if (!res.ok || !json?.token) {
        throw new Error(
          json?.error || 'Server notifikasi tidak merespons. Pastikan backend sudah aktif.'
        );
      }
      setAdminToken(json.token);
      await refreshAdminStatus(json.token);
      setStatusMessage({
        type: 'success',
        text: isClaim
          ? 'Kata sandi admin notifikasi berhasil ditetapkan.'
          : 'Akses kirim pengumuman telah dibuka.',
      });
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Verifikasi gagal.',
      });
      return false;
    } finally {
      setLoading(false);
    }
  };

  const sendBroadcast = async (title: string, body: string, url = '/') => {
    if (!adminToken) {
      setStatusMessage({
        type: 'error',
        text: 'Verifikasi kata sandi admin notifikasi terlebih dahulu.',
      });
      return false;
    }
    setLoading(true);
    setStatusMessage(null);
    try {
      const res = await fetch('/api/push/broadcast', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ title, body, url }),
      });
      const json = await parseJsonSafe<{
        ok?: boolean;
        sent?: number;
        failed?: number;
        subscriberCount?: number;
        error?: string;
      }>(res);
      if (!res.ok || !json) {
        if (res.status === 401) {
          setAdminToken(null);
          await refreshAdminStatus(null);
        }
        throw new Error(json?.error || 'Gagal mengirim pengumuman. Server tidak merespons.');
      }
      if (typeof json.subscriberCount === 'number') {
        setSubscriberCount(json.subscriberCount);
      }
      setStatusMessage({
        type: 'success',
        text: `Pengumuman terkirim ke ${json.sent ?? 0} perangkat${
          json.failed ? ` (${json.failed} gagal)` : ''
        }.`,
      });
      return true;
    } catch (err: unknown) {
      setStatusMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mengirim pengumuman.',
      });
      return false;
    } finally {
      setLoading(false);
    }
  };

  const lockAdmin = () => {
    setAdminToken(null);
    setAdminStatus((prev) => ({ ...prev, authenticated: false }));
  };

  return {
    isSupported,
    isIOS,
    isStandalone,
    permission,
    isSubscribed,
    subscriberCount,
    vapidConfigured,
    loading,
    statusMessage,
    adminStatus,
    subscribe,
    unsubscribe,
    sendTestPush,
    authenticateAdmin,
    sendBroadcast,
    lockAdmin,
  };
}
