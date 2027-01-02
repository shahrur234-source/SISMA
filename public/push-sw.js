/* Background Web Push, Periodic Sync & Notification Click Handlers for SISMA (v7) */

const BG_IDENTITY_CACHE = 'sisma-bg-identity-v1';
const BG_IDENTITY_URL = '/__sisma_bg_identity__';
const MAX_RECENT_PUSH_TAGS = 80;
const MAX_RECENT_PENDING_HASHES = 30;
const recentSwTagsMemory = new Set();

function isDeduplicatablePushTag(tag) {
  return (
    typeof tag === 'string' &&
    (tag.startsWith('sisma-reset-') ||
      tag.startsWith('sisma-qris-') ||
      tag.startsWith('sisma-ticket-') ||
      tag.startsWith('sisma-ann-') ||
      tag.startsWith('sisma-rem-'))
  );
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener('push', (event) => {
  let data = {
    title: 'SISMA Hijratulfata',
    body: "Ada pemberitahuan baru dari Majlis Maulid Wat Ta'lim Hijratulfata.",
    url: '/',
    tag: `sisma-notification-${Date.now()}`,
    pendingTotal: null,
    pendingHash: '',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        const parsedPending = Number(parsed.pendingTotal);
        data = {
          title: typeof parsed.title === 'string' && parsed.title.trim() ? parsed.title : data.title,
          body: typeof parsed.body === 'string' && parsed.body.trim() ? parsed.body : data.body,
          url: typeof parsed.url === 'string' && parsed.url.startsWith('/') && !parsed.url.startsWith('//')
            ? parsed.url
            : '/',
          tag: typeof parsed.tag === 'string' && parsed.tag.trim() ? parsed.tag : data.tag,
          pendingTotal: Number.isFinite(parsedPending) && parsedPending >= 0 ? parsedPending : null,
          pendingHash: typeof parsed.pendingHash === 'string' ? parsed.pendingHash.trim().slice(0, 64) : '',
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

  const checkAndRecordPushState = async () => {
    const canDedupTag = isDeduplicatablePushTag(data.tag);
    if (canDedupTag && recentSwTagsMemory.has(data.tag)) {
      return { duplicate: true };
    }
    try {
      const cache = await caches.open(BG_IDENTITY_CACHE);
      const idRes = await cache.match(BG_IDENTITY_URL);
      const state = idRes ? await idRes.json().catch(() => ({})) : {};
      const existingTags = Array.isArray(state.recentTags)
        ? state.recentTags.filter((t) => typeof t === 'string')
        : [];
      const existingHashes = Array.isArray(state.recentPendingHashes)
        ? state.recentPendingHashes.filter((h) => typeof h === 'string')
        : [];
      if (canDedupTag && existingTags.includes(data.tag)) {
        recentSwTagsMemory.add(data.tag);
        return { duplicate: true };
      }
      if (data.tag === 'sisma-pending-summary' && data.pendingHash && existingHashes.includes(data.pendingHash)) {
        return { duplicate: true };
      }

      let changed = false;
      if (typeof data.pendingTotal === 'number') {
        if (state.lastPending !== data.pendingTotal) {
          state.lastPending = data.pendingTotal;
          changed = true;
        }
        if (data.pendingTotal > 0 && data.pendingHash) {
          state.lastPendingHash = data.pendingHash;
          state.lastNotifiedPending = data.pendingTotal;
          state.lastNotifiedPendingTs = Date.now();
          if (!existingHashes.includes(data.pendingHash)) {
            state.recentPendingHashes = [data.pendingHash, ...existingHashes].slice(
              0,
              MAX_RECENT_PENDING_HASHES
            );
          }
          changed = true;
        }
      }
      if (canDedupTag) {
        recentSwTagsMemory.add(data.tag);
        if (recentSwTagsMemory.size > MAX_RECENT_PUSH_TAGS) {
          const oldest = recentSwTagsMemory.values().next().value;
          if (oldest) recentSwTagsMemory.delete(oldest);
        }
        state.recentTags = [data.tag, ...existingTags].slice(0, MAX_RECENT_PUSH_TAGS);
        changed = true;
      }
      if (changed) {
        await cache.put(
          BG_IDENTITY_URL,
          new Response(JSON.stringify(state), {
            headers: { 'Content-Type': 'application/json' },
          })
        );
      }
    } catch {
      // ignore cache errors
    }
    return { duplicate: false };
  };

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
          renotify: false,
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
        if (!notifId) return;

        return caches
          .open(BG_IDENTITY_CACHE)
          .then((cache) => cache.match(BG_IDENTITY_URL))
          .then((idRes) => (idRes ? idRes.json().catch(() => ({})) : {}))
          .then((state) => {
            const directGas =
              typeof state?.gasWebAppUrl === 'string' &&
              state.gasWebAppUrl.startsWith('https://script.google.com/')
                ? state.gasWebAppUrl.trim()
                : '';
            if (directGas) {
              return fetch(directGas, {
                method: 'POST',
                headers: { 'Content-Type': 'text/plain;charset=utf-8' },
                redirect: 'follow',
                body: JSON.stringify({
                  action: 'push/ack',
                  payload: {
                    notificationId: notifId,
                    email: typeof state.email === 'string' ? state.email : '',
                    name: typeof state.name === 'string' ? state.name : '',
                  },
                }),
              }).catch(() => {});
            }
            if (!self.registration?.pushManager?.getSubscription) return;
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
          })
          .catch(() => {});
      });
  };

  event.waitUntil(
    checkAndRecordPushState().then(({ duplicate }) => {
      if (duplicate) return undefined;
      return self.clients
        .matchAll({ type: 'window', includeUncontrolled: true })
        .then(showSafeNotification, () => showSafeNotification([]));
    })
  );
});

// Fallback periodic background check for installed PWAs (works even when logged out & closed)
self.addEventListener('periodicsync', (event) => {
  if (event.tag !== 'sisma-bg-check') return;
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(BG_IDENTITY_CACHE);
        const idRes = await cache.match(BG_IDENTITY_URL);
        const state = idRes
          ? await idRes.json().catch(() => ({}))
          : {};
        const params = new URLSearchParams();
        if (state.email) params.set('email', String(state.email));
        if (state.name) params.set('name', String(state.name));
        if (state.altName) params.set('altName', String(state.altName));
        const directGas =
          typeof state.gasWebAppUrl === 'string' &&
          state.gasWebAppUrl.startsWith('https://script.google.com/')
            ? state.gasWebAppUrl.trim()
            : '';
        let summaryEndpoint;
        if (directGas) {
          params.set('action', 'summary');
          summaryEndpoint = `${directGas}${directGas.includes('?') ? '&' : '?'}${params.toString()}`;
        } else {
          const qs = params.toString();
          summaryEndpoint = `/api/push/summary${qs ? `?${qs}` : ''}`;
        }
        const res = await fetch(summaryEndpoint, { cache: 'no-store', redirect: 'follow' });
        if (!res.ok) return;
        const summary = await res.json();
        let changed = false;

        const existingTags = Array.isArray(state.recentTags)
          ? state.recentTags.filter((t) => typeof t === 'string')
          : [];
        const existingHashes = Array.isArray(state.recentPendingHashes)
          ? state.recentPendingHashes.filter((h) => typeof h === 'string')
          : [];
        const recordTag = (tag) => {
          if (!tag || existingTags.includes(tag)) return;
          existingTags.unshift(tag);
          state.recentTags = existingTags.slice(0, MAX_RECENT_PUSH_TAGS);
          recentSwTagsMemory.add(tag);
          changed = true;
        };

        const ann = summary?.latestAnnouncement;
        const annTs = ann?.createdAt ? Date.parse(ann.createdAt) : NaN;
        const prevAnnTs = Number(state.lastAnnTs || 0);
        const isOlderThanSeen =
          Number.isFinite(annTs) && prevAnnTs > 0 && annTs <= prevAnnTs;
        const annTag = ann?.id ? `sisma-ann-${ann.id}` : '';
        if (
          ann?.id &&
          ann.title &&
          ann.body &&
          ann.id !== state.lastAnnId &&
          !existingTags.includes(annTag) &&
          !isOlderThanSeen
        ) {
          state.lastAnnId = ann.id;
          if (Number.isFinite(annTs)) {
            state.lastAnnTs = Math.max(prevAnnTs, annTs);
          }
          recordTag(annTag);
          changed = true;
          await self.registration.showNotification(ann.title, {
            body: ann.body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-badge-96x96.png?v=4',
            tag: annTag,
            renotify: false,
            requireInteraction: true,
            vibrate: [250, 120, 250, 120, 250],
            data: { url: ann.url || '/' },
          }).catch(() => {});
        }

        const rem = summary?.latestMemberReminder;
        const remTag = rem?.id ? `sisma-rem-${rem.id}` : '';
        if (
          rem?.id &&
          rem.title &&
          rem.body &&
          rem.id !== state.lastRemId &&
          !existingTags.includes(remTag)
        ) {
          state.lastRemId = rem.id;
          recordTag(remTag);
          changed = true;
          await self.registration.showNotification(rem.title, {
            body: rem.body,
            icon: '/pwa-192x192.png',
            badge: '/pwa-badge-96x96.png?v=4',
            tag: remTag,
            renotify: false,
            requireInteraction: true,
            vibrate: [250, 120, 250, 120, 250],
            data: { url: rem.url || '/' },
          }).catch(() => {});
        }

        if (state.isManager && typeof summary?.pendingTotal === 'number') {
          const nextPending = summary.pendingTotal;
          const nextHash =
            typeof summary?.pendingHash === 'string' ? summary.pendingHash.trim().slice(0, 64) : '';
          const customMsg =
            typeof summary?.pendingMessage === 'string' && summary.pendingMessage.trim()
              ? summary.pendingMessage.trim().slice(0, 220)
              : `Ada ${nextPending} pengajuan/tiket yang menunggu konfirmasi pengurus.`;

          if (nextPending === 0) {
            // Do NOT clear recentPendingHashes / lastNotifiedPendingTs so a transient 0 never re-alerts
            if (state.lastPending !== 0) {
              state.lastPending = 0;
              changed = true;
            }
          } else {
            const nowMs = Date.now();
            const prevPending = typeof state.lastPending === 'number' ? state.lastPending : -1;
            const lastNotifiedCount =
              typeof state.lastNotifiedPending === 'number' ? state.lastNotifiedPending : -1;
            const lastNotifiedTs = Number(state.lastNotifiedPendingTs || 0);
            const seenHash =
              Boolean(nextHash) &&
              (state.lastPendingHash === nextHash || existingHashes.includes(nextHash));
            const sameCountRecently =
              lastNotifiedCount === nextPending && nowMs - lastNotifiedTs < 30 * 60 * 1000;

            if (prevPending >= 0 && nextPending > prevPending && !seenHash && !sameCountRecently) {
              await self.registration.showNotification('Pemberitahuan Baru SISMA', {
                body: customMsg,
                icon: '/pwa-192x192.png',
                badge: '/pwa-badge-96x96.png?v=4',
                tag: 'sisma-pending-summary',
                renotify: false,
                requireInteraction: true,
                vibrate: [250, 120, 250, 120, 250],
                data: { url: '/' },
              }).catch(() => {});
              state.lastNotifiedPending = nextPending;
              state.lastNotifiedPendingTs = nowMs;
              if (nextHash) {
                state.lastPendingHash = nextHash;
                state.recentPendingHashes = [nextHash, ...existingHashes].slice(
                  0,
                  MAX_RECENT_PENDING_HASHES
                );
              }
              changed = true;
            }
            if (state.lastPending !== nextPending) {
              state.lastPending = nextPending;
              changed = true;
            }
            if (nextHash && prevPending < 0) {
              state.lastPendingHash = nextHash;
              if (!existingHashes.includes(nextHash)) {
                state.recentPendingHashes = [nextHash, ...existingHashes].slice(
                  0,
                  MAX_RECENT_PENDING_HASHES
                );
              }
              changed = true;
            }
          }
        }

        if (changed) {
          await cache.put(
            BG_IDENTITY_URL,
            new Response(JSON.stringify(state), {
              headers: { 'Content-Type': 'application/json' },
            })
          );
        }
      } catch {
        // Ignore offline errors during periodic background check
      }
    })()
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
