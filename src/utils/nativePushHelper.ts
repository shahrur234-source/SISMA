import { Capacitor, registerPlugin } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';

export const NATIVE_CHANNEL_ID = 'sisma_channel';

interface SismaNativeCapabilitiesPlugin {
  getCapabilities: () => Promise<{ hasFirebase: boolean }>;
}

const SismaNative = registerPlugin<SismaNativeCapabilitiesPlugin>('SismaNative');

let nativeInitialized = false;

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

/**
 * Displays a native Android notification routed strictly through `sisma_channel`
 * (USAGE_NOTIFICATION / Notification Volume, R.raw.sisma_notif, IMPORTANCE_HIGH pop-up,
 * and monochrome status bar icon ic_stat_sisma).
 */
export async function showNativeLocalNotification(
  title: string,
  body: string,
  url = '/'
): Promise<boolean> {
  if (!isAnyNativeApp()) return false;
  try {
    const perm = await LocalNotifications.checkPermissions();
    if (perm.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions();
      if (req.display !== 'granted') return false;
    }
    await LocalNotifications.schedule({
      notifications: [
        {
          id: Math.floor((Date.now() % 2_000_000_000) + Math.random() * 1000),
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
 * Initializes native Android notification channels, permissions, and (when Firebase is bundled) FCM registration.
 */
export async function initNativeNotifications(userLabel?: string): Promise<boolean> {
  if (!isAnyNativeApp()) {
    return false;
  }

  try {
    // 1. Minta izin notifikasi lokal (Android 13+ POST_NOTIFICATIONS) meski belum pakai FCM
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
        try {
          await fetch('/api/push/subscribe-native', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              token: token.value,
              platform: Capacitor.getPlatform(),
              label: userLabel?.slice(0, 60),
            }),
          });
        } catch {
          // ignore offline
        }
      });

      await PushNotifications.addListener('pushNotificationReceived', async (notification) => {
        await showNativeLocalNotification(
          notification.title || 'SISMA Hijratulfata',
          notification.body || '',
          typeof notification.data?.url === 'string' ? notification.data.url : '/'
        );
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
