/* AY SE Crochet — Device Notification Service Worker */

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

// Handles incoming server Web Push messages (when FCM/VAPID push server is configured)
self.addEventListener('push', (event) => {
  let payload = {
    title: 'AY SE Crochet',
    body: 'يوجد تحديث جديد في المتجر.',
    url: '/',
    tag: 'ayse-store-update',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      if (parsed && typeof parsed === 'object') {
        payload = {
          title: typeof parsed.title === 'string' && parsed.title ? parsed.title : payload.title,
          body: typeof parsed.body === 'string' && parsed.body ? parsed.body : payload.body,
          url:
            typeof parsed.url === 'string' &&
            parsed.url.startsWith('/') &&
            !parsed.url.startsWith('//')
              ? parsed.url
              : '/',
          tag: typeof parsed.tag === 'string' && parsed.tag ? parsed.tag : payload.tag,
        };
      }
    } catch {
      const text = event.data.text();
      if (text) payload.body = text;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: '/assets/ayse-favicon.png',
      badge: '/assets/ayse-favicon.png',
      tag: payload.tag,
      dir: 'rtl',
      lang: 'ar',
      vibrate: [180, 80, 180],
      data: { url: payload.url },
    })
  );
});

// Bring user right back into the store when tapping an OS device notification
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl =
    event.notification.data && typeof event.notification.data.url === 'string'
      ? event.notification.data.url
      : '/';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          client.focus();
          client.postMessage({
            type: 'ayse_notification_click',
            tag: event.notification.tag || '',
            targetUrl,
          });
          return;
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});
