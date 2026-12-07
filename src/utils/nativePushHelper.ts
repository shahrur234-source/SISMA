import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { PushNotifications } from '@capacitor/push-notifications';

export const NATIVE_CHANNEL_ID = 'sisma_channel';

export function isNativeAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export function isAnyNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * Initializes native Android notification channels and permissions.
 * Binds sound to res/raw/sisma_notif.mp3 and routes through USAGE_NOTIFICATION (Notification Volume slider).
 */
export async function initNativeNotifications(userLabel?: string): Promise<boolean> {
  if (!isAnyNativeApp()) {
    return false;
  }

  try {
    // 1. Pastikan channel native Android terdaftar dengan suara sisma_notif & prioritas tinggi (heads-up pop up)
    if (Capacitor.getPlatform() === 'android') {
      try {
        await PushNotifications.createChannel({
          id: NATIVE_CHANNEL_ID,
          name: 'Pemberitahuan SISMA',
          description: 'Notifikasi pengumuman, agenda, dan iuran Majlis Hijratulfata',
          importance: 5, // High importance -> floating heads-up banner
          sound: 'sisma_notif.mp3',
          visibility: 1, // Public on lockscreen
          vibration: true,
          lights: true,
          lightColor: '#0F74C7',
        });
      } catch {
        // channel already created by MainActivity or plugin
      }

      try {
        await LocalNotifications.createChannel({
          id: NATIVE_CHANNEL_ID,
          name: 'Pemberitahuan SISMA',
          description: 'Notifikasi pengumuman, agenda, dan iuran Majlis Hijratulfata',
          importance: 5,
          sound: 'sisma_notif.mp3',
          visibility: 1,
          vibration: true,
          lights: true,
          lightColor: '#0F74C7',
        });
      } catch {
        // ignore
      }
    }

    // 2. Minta izin notifikasi Android 13+
    const permStatus = await PushNotifications.checkPermissions();
    if (permStatus.receive !== 'granted') {
      const requested = await PushNotifications.requestPermissions();
      if (requested.receive !== 'granted') {
        return false;
      }
    }

    // 3. Daftarkan token FCM ke server
    await PushNotifications.register();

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
      // Jika aplikasi sedang dibuka, mainkan local notification via sisma_channel
      try {
        await LocalNotifications.schedule({
          notifications: [
            {
              id: Date.now() % 100000,
              title: notification.title || 'SISMA Hijratulfata',
              body: notification.body || '',
              channelId: NATIVE_CHANNEL_ID,
              sound: 'sisma_notif.mp3',
              smallIcon: 'ic_stat_sisma',
              iconColor: '#0F74C7',
              extra: notification.data,
            },
          ],
        });
      } catch {
        // ignore
      }
    });

    await PushNotifications.addListener('pushNotificationActionPerformed', (notification) => {
      const url = notification.notification.data?.url;
      if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) {
        window.location.hash = url;
      }
    });

    return true;
  } catch {
    return false;
  }
}
