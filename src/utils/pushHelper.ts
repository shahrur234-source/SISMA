/* Shared browser Web Push & OS status bar notification helpers */
import { isNativeAndroidApp, showNativeLocalNotification } from './nativePushHelper';
import { getDirectGasWebAppUrl } from './sheetsApi';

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
    const pushReg = await navigator.serviceWorker.register('/push-sw.js?v=7', {
      scope: '/',
      updateViaCache: 'none',
    });
    if (pushReg.active) return pushReg;
    return await navigator.serviceWorker.ready;
  }
}

const BG_IDENTITY_CACHE = 'sisma-bg-identity-v1';
const BG_IDENTITY_URL = '/__sisma_bg_identity__';
const MAX_BG_RECENT_TAGS = 80;

interface BgIdentityState {
  email?: string;
  name?: string;
  altName?: string;
  isManager?: boolean;
  gasWebAppUrl?: string;
  lastAnnId?: string;
  lastAnnTs?: number;
  lastRemId?: string;
  lastPending?: number;
  lastPendingHash?: string;
  lastNotifiedPending?: number;
  lastNotifiedPendingTs?: number;
  recentTags?: string[];
}

export async function saveBackgroundNotificationIdentity(identity: {
  email?: string;
  name?: string;
  altName?: string;
  isManager?: boolean;
  gasWebAppUrl?: string;
}): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await caches.open(BG_IDENTITY_CACHE);
    const existingRes = await cache.match(BG_IDENTITY_URL);
    const prev = existingRes
      ? ((await existingRes.json().catch(() => null)) as BgIdentityState | null)
      : null;

    const resolvedGasUrl =
      (identity.gasWebAppUrl && identity.gasWebAppUrl.trim()) ||
      getDirectGasWebAppUrl() ||
      prev?.gasWebAppUrl ||
      '';

    const merged: BgIdentityState = {
      ...(prev && typeof prev === 'object' ? prev : {}),
      email: identity.email?.trim().toLowerCase() || prev?.email || '',
      name: identity.name?.trim() || prev?.name || '',
      altName: identity.altName?.trim() || prev?.altName || '',
      isManager:
        typeof identity.isManager === 'boolean' ? identity.isManager : Boolean(prev?.isManager),
      gasWebAppUrl: resolvedGasUrl,
      lastAnnId: prev?.lastAnnId || '',
      lastRemId: prev?.lastRemId || '',
      lastPending: typeof prev?.lastPending === 'number' ? prev.lastPending : -1,
      lastPendingHash: typeof prev?.lastPendingHash === 'string' ? prev.lastPendingHash : '',
      lastNotifiedPending:
        typeof prev?.lastNotifiedPending === 'number' ? prev.lastNotifiedPending : -1,
      lastNotifiedPendingTs:
        typeof prev?.lastNotifiedPendingTs === 'number' ? prev.lastNotifiedPendingTs : 0,
      recentTags: Array.isArray(prev?.recentTags)
        ? prev.recentTags.filter((t): t is string => typeof t === 'string').slice(0, MAX_BG_RECENT_TAGS)
        : [],
    };
    await cache.put(
      BG_IDENTITY_URL,
      new Response(JSON.stringify(merged), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Non-fatal in private browsing or restricted contexts
  }
}

export async function hasBackgroundTagNotified(tag: string): Promise<boolean> {
  const cleanTag = typeof tag === 'string' ? tag.trim() : '';
  if (!cleanTag || typeof window === 'undefined' || !('caches' in window)) return false;
  try {
    const cache = await caches.open(BG_IDENTITY_CACHE);
    const res = await cache.match(BG_IDENTITY_URL);
    if (!res) return false;
    const state = (await res.json().catch(() => null)) as BgIdentityState | null;
    return Array.isArray(state?.recentTags) && state.recentTags.includes(cleanTag);
  } catch {
    return false;
  }
}

export async function markBackgroundTagNotified(tag: string): Promise<void> {
  const cleanTag = typeof tag === 'string' ? tag.trim() : '';
  if (!cleanTag || typeof window === 'undefined' || !('caches' in window)) return;
  try {
    const cache = await caches.open(BG_IDENTITY_CACHE);
    const res = await cache.match(BG_IDENTITY_URL);
    const prev = res
      ? ((await res.json().catch(() => null)) as BgIdentityState | null)
      : null;
    const prevTags = Array.isArray(prev?.recentTags)
      ? prev.recentTags.filter((t): t is string => typeof t === 'string')
      : [];
    if (prevTags.includes(cleanTag)) return;
    const nextState: BgIdentityState = {
      ...(prev && typeof prev === 'object' ? prev : {}),
      recentTags: [cleanTag, ...prevTags].slice(0, MAX_BG_RECENT_TAGS),
    };
    await cache.put(
      BG_IDENTITY_URL,
      new Response(JSON.stringify(nextState), {
        headers: { 'Content-Type': 'application/json' },
      })
    );
  } catch {
    // Non-fatal
  }
}

async function registerPeriodicBackgroundCheck(reg: ServiceWorkerRegistration): Promise<void> {
  try {
    const periodicReg = reg as ServiceWorkerRegistration & {
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    };
    if (!periodicReg.periodicSync) return;
    if ('permissions' in navigator && typeof navigator.permissions.query === 'function') {
      const status = await navigator.permissions
        .query({ name: 'periodic-background-sync' as PermissionName })
        .catch(() => null);
      if (status && status.state !== 'granted') return;
    }
    await periodicReg.periodicSync.register('sisma-bg-check', {
      minInterval: 15 * 60 * 1000,
    });
  } catch {
    // Unsupported or browser-restricted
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
    return showNativeLocalNotification(title, body, url, annId, remId, options?.tag);
  }

  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  const tag = options?.tag || `sisma-notification-${Date.now()}`;
  const isForegroundFocused =
    typeof document !== 'undefined' &&
    document.visibilityState === 'visible' &&
    typeof document.hasFocus === 'function' &&
    document.hasFocus();

  // Di Chrome/Android, silent:true tidak boleh digabung dengan vibrate atau renotify (memicu TypeError).
  // Saat aplikasi di latar belakang / sedang logout & tidak aktif, tampilkan notifikasi heads-up penuh dengan getar & suara.
  const notifOptions: NotificationOptions & {
    timestamp?: number;
    renotify?: boolean;
    vibrate?: number[];
  } = isForegroundFocused
    ? {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-badge-96x96.png?v=4',
        tag,
        silent: true,
        timestamp: Date.now(),
        data: { url },
      }
    : {
        body,
        icon: '/pwa-192x192.png',
        badge: '/pwa-badge-96x96.png?v=4',
        tag,
        renotify: false,
        requireInteraction: true,
        vibrate: [250, 120, 250, 120, 250],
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
    const keyRes = await fetch('/api/push/public-key');
    if (!keyRes.ok) return { subscription: null };
    const keyData = (await keyRes.json()) as {
      publicKey?: string;
      subscriberCount?: number;
    };
    if (!keyData?.publicKey) return { subscription: null };

    const appServerKey = urlBase64ToUint8Array(keyData.publicKey);
    const reg = await ensurePushServiceWorkerReady();
    void registerPeriodicBackgroundCheck(reg);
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
