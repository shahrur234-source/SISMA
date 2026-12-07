/* Background Web Push & Notification Click Handlers for SISMA (v3) */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'SISMA Hijratulfata',
    body: 'Ada pemberitahuan baru dari Majlis Maulid Wat Ta\'lim Hijratulfata.',
    url: '/',
    tag: `sisma-notification-${Date.now()}`,
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        data = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : data.title,
          body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : data.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') && !parsed.url.startsWith('//')
            ? parsed.url
            : '/',
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : data.tag,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) data.body = text;
    }
  }

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clientList) => {
        const hasOpenClient = clientList.some(
          (c) => c.visibilityState === 'visible' || c.focused
        );
        const options = {
          body: data.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-badge-96x96.png?v=3',
          sound: '/sisma-notif.mp3',
          tag: data.tag,
          renotify: true,
          // Saat aplikasi terbuka, bisukan nada bawaan HP agar hanya suara kustom "SISMA" yang berbunyi
          silent: hasOpenClient,
          // Tampilkan pop-up notifikasi tetap terlihat jelas di layar HP
          requireInteraction: true,
          timestamp: Date.now(),
          data: { url: data.url },
          vibrate: [250, 120, 250, 120, 250],
          actions: [
            {
              action: 'open',
              title: 'Buka SISMA',
            },
          ],
        };

        return self.registration.showNotification(data.title, options).then(() => {
          for (const client of clientList) {
            try {
              client.postMessage({ type: 'SISMA_PUSH_SHOWN', tag: data.tag });
            } catch {
              // ignore messaging errors
            }
          }
        });
      })
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data &&
    typeof event.notification.data.url === 'string' &&
    event.notification.data.url.startsWith('/') &&
    !event.notification.data.url.startsWith('//')
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.focus();
          if ('navigate' in client && targetUrl !== '/') {
            return client.navigate(targetUrl);
          }
          return client;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
