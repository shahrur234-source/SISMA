import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';

export const NATIVE_CHANNEL_ID = 'sisma_channel';

interface SismaNativeCapabilitiesPlugin {
  getCapabilities: () => Promise<{ hasFirebase: boolean; hasNotificationPermission?: boolean }>;
  showNotification: (opts: {
    title: string;
    body: string;
    url?: string;
    announcementId?: string;
    reminderId?: string;
    tag?: string;
  }) => Promise<void>;
  syncSessionState: (opts: {
    isManager?: boolean;
    lastAnnId?: string;
    lastReminderId?: string;
    userEmail?: string;
    userName?: string;
    pendingTotal?: number;
  }) => Promise<void>;
  getSyncState: () => Promise<{
    lastAnnId?: string;
    lastReminderId?: string;
    lastPending?: number;
  }>;
  ensureBackgroundService: () => Promise<{ started?: boolean }>;
  clearWebCache: () => Promise<void>;
  openExternalBrowser: (opts: { url: string }) => Promise<{ opened?: boolean }>;
  consumePendingAuthCallback: () => Promise<{ url?: string }>;
  openBiometricSettings: () => Promise<{ opened?: boolean }>;
}

const SismaNative = registerPlugin<SismaNativeCapabilitiesPlugin>('SismaNative');

let nativeInitialized = false;
let latestFcmToken: string | null = null;
let latestNativeUser: { label?: string; email?: string; name?: string } = {};

async function postNativeTokenToServer(token: string): Promise<void> {
  if (!token) return;
  try {
    await fetch('/api/push/subscribe-native', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        token,
        platform: Capacitor.getPlatform(),
        label: latestNativeUser.label?.slice(0, 60),
        email: latestNativeUser.email?.trim().toLowerCase().slice(0, 160),
        name: latestNativeUser.name?.trim().slice(0, 120),
      }),
    });
  } catch {
    // ignore offline
  }
}

export function isNativeAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isAnyNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

async function hasBundledFirebaseConfig(): Promise<boolean> {
  try {
    const res = await SismaNative.getCapabilities();
    return Boolean(res?.hasFirebase);
  } catch {
    return false;
  }
}

export async function clearNativeWebCache(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await SismaNative.clearWebCache();
  } catch {
    // Ignore on older APK binaries without clearWebCache
  }
}

export async function openExternalBrowser(url: string): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await SismaNative.openExternalBrowser({ url });
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export async function consumePendingNativeAuthCallback(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.consumePendingAuthCallback();
    return typeof res?.url === 'string' ? res.url.trim() : '';
  } catch {
    return '';
  }
}

export async function openDeviceBiometricSettings(): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  try {
    const res = await SismaNative.openBiometricSettings();
    return Boolean(res?.opened);
  } catch {
    return false;
  }
}

export function isStandaloneMobilePwa(): boolean {
  if (isAnyNativeApp() || typeof window === 'undefined') return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    window.matchMedia?.('(display-mode: minimal-ui)').matches === true ||
    nav.standalone === true;
  if (!isStandalone) return false;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(nav.userAgent || '');
}

export function getClientPlatformHint(): 'apk' | 'pwa' | 'web' {
  if (isNativeAndroidApp()) return 'apk';
  if (isStandaloneMobilePwa()) return 'pwa';
  return 'web';
}

const VISIT_TOKEN_STORAGE_KEY = 'sisma_visit_token_v1';

export function saveClientVisitToken(token?: string | null): void {
  if (typeof token !== 'string' || !token.trim()) return;
  try {
    localStorage.setItem(VISIT_TOKEN_STORAGE_KEY, token.trim());
  } catch {
    // ignore storage errors
  }
}

export function readClientVisitToken(): string {
  try {
    return localStorage.getItem(VISIT_TOKEN_STORAGE_KEY)?.trim() || '';
  } catch {
    return '';
  }
}

export function clearClientVisitToken(): void {
  try {
    localStorage.removeItem(VISIT_TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export async function syncNativeSessionState(opts: {
  isManager?: boolean;
  lastAnnId?: string;
  lastReminderId?: string;
  userEmail?: string;
  userName?: string;
  pendingTotal?: number;
}): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    await SismaNative.syncSessionState(opts);
  } catch {
    // Ignore on older APK binaries without syncSessionState
  }
}

export async function getNativeLastNotifiedAnnId(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.getSyncState();
    return typeof res?.lastAnnId === 'string' ? res.lastAnnId : '';
  } catch {
    return '';
  }
}

export async function getNativeLastNotifiedReminderId(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  try {
    const res = await SismaNative.getSyncState();
    return typeof res?.lastReminderId === 'string' ? res.lastReminderId : '';
  } catch {
    return '';
  }
}

/**
 * Displays a native Android notification routed strictly through `sisma_channel`
 * (USAGE_NOTIFICATION / Notification Volume, R.raw.sisma_notif, IMPORTANCE_HIGH pop-up,
 * VISIBILITY_PUBLIC, and monochrome status bar icon ic_stat_sisma).
 */
function hashNotificationTag(tag: string): number {
  let hash = 0;
  for (let i = 0; i < tag.length; i += 1) {
    hash = (hash * 31 + tag.charCodeAt(i)) | 0;
  }
  return 10000 + (hash & 0x3fffffff);
}

export async function showNativeLocalNotification(
  title: string,
  body: string,
  url = '/',
  announcementId?: string,
  reminderId?: string,
  tag?: string
): Promise<boolean> {
  if (!isAnyNativeApp()) return false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return false;
    }

    const resolvedTag =
      tag?.trim() ||
      (announcementId ? `sisma-ann-${announcementId}` : reminderId ? `sisma-rem-${reminderId}` : undefined);

    if (isNativeAndroidApp()) {
      try {
        await SismaNative.showNotification({
          title: title || 'SISMA Hijratulfata',
          body: body || '',
          url,
          announcementId,
          reminderId,
          tag: resolvedTag,
        });
        return true;
      } catch {
        // Fallback to LocalNotifications plugin on older APK binaries
      }
    }

    const fallbackId = resolvedTag
      ? hashNotificationTag(resolvedTag)
      : Math.floor((Date.now() % 2_000_000_000) + Math.random() * 1000);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: fallbackId,
          title: title || 'SISMA Hijratulfata',
          body: body || '',
          channelId: NATIVE_CHANNEL_ID,
          sound: 'sisma_notif.mp3',
          smallIcon: 'ic_stat_sisma',
          iconColor: '#0F74C7',
          extra: { url },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Initializes native Android notification channels, permissions, background service,
 * and (when Firebase is bundled) FCM registration.
 */
export async function initNativeNotifications(
  userLabel?: string,
  userEmail?: string,
  userName?: string
): Promise<boolean> {
  if (!isAnyNativeApp()) {
    return false;
  }

  if (userLabel?.trim()) {
    latestNativeUser.label = userLabel.trim();
  }
  if (userEmail?.trim()) {
    latestNativeUser.email = userEmail.trim().toLowerCase();
  }
  if (userName?.trim()) {
    latestNativeUser.name = userName.trim();
  }

  if (latestFcmToken && (latestNativeUser.email || latestNativeUser.name)) {
    void postNativeTokenToServer(latestFcmToken);
  }

  try {
    // 1. Minta izin notifikasi lokal (Android 13+ POST_NOTIFICATIONS) & nyalakan layanan latar belakang
    try {
      const localPerm = await LocalNotifications.checkPermissions();
      if (localPerm.display !== 'granted') {
        await LocalNotifications.requestPermissions();
      }
      if (!nativeInitialized) {
        await LocalNotifications.addListener(
          'localNotificationActionPerformed',
          (action) => {
            const url = action.notification.extra?.url;
            if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
              window.location.hash = url;
            }
          }
        );
      }
      if (isNativeAndroidApp()) {
        await SismaNative.ensureBackgroundService().catch(() => {});
      }
    } catch {
      // ignore local notification setup error
    }

    // 2. Hanya panggil Firebase PushNotifications.register() jika google-services.json tersedia di APK
    const hasFirebase = await hasBundledFirebaseConfig();
    if (!hasFirebase) {
      nativeInitialized = true;
      return true;
    }

    const permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') {
      const requested = await PushNotifications.requestPermissions();
      if (requested.receive !== 'granted') {
        nativeInitialized = true;
        return false;
      }
    }

    if (!nativeInitialized) {
      PushNotifications.removeAllListeners();

      await PushNotifications.addListener('registration', async (token) => {
        latestFcmToken = token.value;
        await postNativeTokenToServer(token.value);
      });

      await PushNotifications.addListener('pushNotificationReceived', async (notification) => {
        const notifId =
          typeof notification.data?.notificationId === 'string'
            ? notification.data.notificationId.trim()
            : '';
        if (notifId && (latestNativeUser.email || latestNativeUser.name)) {
          void fetch('/api/push/ack', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              notificationId: notifId,
              email: latestNativeUser.email,
              name: latestNativeUser.name,
            }),
          }).catch(() => {});
        }
        // On Android, SismaFirebaseMessagingService already displays the high-priority
        // sisma_channel notification directly; only schedule local notification on non-Android.
        if (!isNativeAndroidApp()) {
          await showNativeLocalNotification(
            notification.title || 'SISMA Hijratulfata',
            notification.body || '',
            typeof notification.data?.url === 'string' ? notification.data.url : '/',
            notifId.startsWith('ann-') ? notifId : undefined,
            notifId.startsWith('rem-') ? notifId : undefined
          );
        }
      });

      await PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
        const url = notification.notification.data?.url;
        if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
          window.location.hash = url;
        }
      });
    }

    await PushNotifications.register();
    nativeInitialized = true;
    return true;
  } catch {
    return false;
  }
}
