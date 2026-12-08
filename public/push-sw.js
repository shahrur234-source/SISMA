/* Background Web Push & Notification Click Handlers for SISMA (v4) */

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
      try {
        const text = event.data.text();
        if (text) data.body = text;
      } catch {
        // keep defaults
      }
    }
  }

  const showSafeNotification = (clientList) => {
    const hasFocusedClient = Array.isArray(clientList) && clientList.some(
      (c) => c.focused === true && c.visibilityState === 'visible'
    );

    // PENTING: Di Chrome/Android, silent:true TIDAK BOLEH digabung dengan vibrate (memicu TypeError)
    const options = hasFocusedClient
      ? {
          body: data.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-badge-96x96.png?v=4',
          tag: data.tag,
          silent: true,
          timestamp: Date.now(),
          data: { url: data.url },
        }
      : {
          body: data.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-badge-96x96.png?v=4',
          tag: data.tag,
          renotify: true,
          requireInteraction: true,
          vibrate: [250, 120, 250, 120, 250],
          timestamp: Date.now(),
          data: { url: data.url },
          actions: [
            {
              action: 'open',
              title: 'Buka SISMA',
            },
          ],
        };

    return self.registration
      .showNotification(data.title, options)
      .catch(() =>
        self.registration.showNotification(data.title, {
          body: data.body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-badge-96x96.png?v=4',
          data: { url: data.url },
        })
      )
      .then(() => {
        if (Array.isArray(clientList)) {
          for (const client of clientList) {
            try {
              client.postMessage({
                type: 'SISMA_PUSH_SHOWN',
                tag: data.tag,
                title: data.title,
                body: data.body,
              });
            } catch {
              // ignore messaging errors
            }
          }
        }

        const notifId =
          typeof data.tag === 'string' && data.tag.startsWith('sisma-ann-')
            ? data.tag.slice('sisma-ann-'.length)
            : typeof data.tag === 'string' && data.tag.startsWith('sisma-rem-')
              ? data.tag.slice('sisma-rem-'.length)
              : '';
        if (!notifId || !self.registration?.pushManager?.getSubscription) return;

        return self.registration.pushManager
          .getSubscription()
          .then((sub) => {
            if (!sub || !sub.endpoint) return;
            return fetch('/api/push/ack', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                notificationId: notifId,
                endpoint: sub.endpoint,
              }),
            }).catch(() => {});
          })
          .catch(() => {});
      });
  };

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(showSafeNotification, () => showSafeNotification([]))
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
