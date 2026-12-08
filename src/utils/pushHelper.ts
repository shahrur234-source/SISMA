/* Shared browser Web Push & OS status bar notification helpers */
import { isNativeAndroidApp, showNativeLocalNotification } from './nativePushHelper';

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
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

export function doesSubscriptionMatchKey(
  sub: PushSubscription,
  appServerKey: Uint8Array
): boolean {
  try {
    const existingKey = sub.options?.applicationServerKey;
    if (!existingKey) return true;
    const existingBytes = new Uint8Array(existingKey);
    return (
      existingBytes.length === appServerKey.length &&
      existingBytes.every((b, idx) => b === appServerKey[idx])
    );
  } catch {
    return true;
  }
}

export async function ensurePushServiceWorkerReady(): Promise<ServiceWorkerRegistration> {
  const existing = await navigator.serviceWorker.getRegistration();
  if (existing) {
    void existing.update().catch(() => {});
    return navigator.serviceWorker.ready;
  }

  // Try production PWA SW first, fallback to standalone push-sw.js (always works in dev & prod)
  try {
    await navigator.serviceWorker.register('/sw.js', {
      scope: '/',
      updateViaCache: 'none',
    });
    return await navigator.serviceWorker.ready;
  } catch {
    const pushReg = await navigator.serviceWorker.register('/push-sw.js?v=4', {
      scope: '/',
      updateViaCache: 'none',
    });
    if (pushReg.active) return pushReg;
    return await navigator.serviceWorker.ready;
  }
}

/**
 * Displays an OS status bar notification via ServiceWorkerRegistration.showNotification
 * (required on Android Chrome & installed PWAs where `new Notification()` fails).
 */
export async function showStatusBarNotification(
  title: string,
  body: string,
  options?: { tag?: string; url?: string }
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const url =
    options?.url && options.url.startsWith('/') && !options.url.startsWith('//')
      ? options.url
      : '/';

  // Di dalam APK Android native, gunakan NotificationChannel native (Volume Notifikasi + sisma_notif.mp3)
  if (isNativeAndroidApp()) {
    const annId =
      options?.tag && options.tag.startsWith('sisma-ann-')
        ? options.tag.slice('sisma-ann-'.length)
        : undefined;
    const remId =
      options?.tag && options.tag.startsWith('sisma-rem-')
        ? options.tag.slice('sisma-rem-'.length)
        : undefined;
    return showNativeLocalNotification(title, body, url, annId, remId);
  }

  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const tag = options?.tag || `sisma-notification-${Date.now()}`;

  // Di Chrome/Android, silent:true tidak boleh digabung dengan vibrate atau renotify (memicu TypeError)
  const notifOptions: NotificationOptions & {
    timestamp?: number;
  } = {
    body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-badge-96x96.png?v=4',
    tag,
    silent: true,
    timestamp: Date.now(),
    data: { url },
  };

  if ('serviceWorker' in navigator) {
    try {
      const reg = await ensurePushServiceWorkerReady();
      await reg.showNotification(title, notifOptions).catch(() =>
        reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-badge-96x96.png?v=4',
          data: { url },
        })
      );
      return true;
    } catch {
      // Fall through to standard Notification API for desktop browsers without SW
    }
  }

  try {
    new Notification(title, notifOptions);
    return true;
  } catch {
    return false;
  }
}

/**
 * Silently repairs/re-subscribes and re-syncs the device's Web Push subscription
 * whenever notification permission is already granted (e.g. after VAPID key rotation or app reopen).
 */
export async function syncGrantedPushSubscription(
  userLabel?: string,
  userEmail?: string,
  userName?: string
): Promise<{ subscription: PushSubscription | null; subscriberCount?: number }> {
  if (
    typeof window === 'undefined' ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window) ||
    Notification.permission !== 'granted'
  ) {
    return { subscription: null };
  }

  try {
    const keyRes = await fetch('/api/push/public-key', { cache: 'no-store' });
    if (!keyRes.ok) return { subscription: null };
    const keyData = (await keyRes.json()) as {
      publicKey?: string;
      subscriberCount?: number;
    };
    if (!keyData?.publicKey) return { subscription: null };

    const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
    const reg = await ensurePushServiceWorkerReady();
    let sub = await reg.pushManager.getSubscription();

    // Auto-repair stale subscription created with an older VAPID key
    if (sub && !doesSubscriptionMatchKey(sub, appServerKey)) {
      try {
        await sub.unsubscribe();
      } catch {
        // ignore unsubscribe error
      }
      sub = null;
    }

    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey,
      });
    }

    const saveRes = await fetch('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        subscription: sub.toJSON(),
        label: userLabel?.slice(0, 60),
        email: userEmail?.trim().toLowerCase().slice(0, 160),
        name: userName?.trim().slice(0, 120),
      }),
    });
    if (saveRes.ok) {
      const saveJson = (await saveRes.json()) as { subscriberCount?: number };
      return {
        subscription: sub,
        subscriberCount:
          typeof saveJson?.subscriberCount === 'number'
            ? saveJson.subscriberCount
            : keyData.subscriberCount,
      };
    }

    return { subscription: sub, subscriberCount: keyData.subscriberCount };
  } catch {
    return { subscription: null };
  }
}

/**
 * Requests notification permission (if still 'default') and binds Web Push subscription
 * directly during a user gesture such as Register or Login so newly registered
 * members and pengurus immediately receive background notifications.
 */
export async function ensurePushSubscribedOnUserAction(
  userLabel?: string,
  userEmail?: string,
  userName?: string
): Promise<{ subscription: PushSubscription | null; subscriberCount?: number }> {
  if (
    typeof window === 'undefined' ||
    isNativeAndroidApp() ||
    !('serviceWorker' in navigator) ||
    !('PushManager' in window) ||
    !('Notification' in window)
  ) {
    return { subscription: null };
  }

  try {
    if (Notification.permission === 'default') {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        return { subscription: null };
      }
    }
    if (Notification.permission === 'granted') {
      return await syncGrantedPushSubscription(userLabel, userEmail, userName);
    }
  } catch {
    // Ignore permission prompt restrictions in iframes/older browsers
  }
  return { subscription: null };
}
