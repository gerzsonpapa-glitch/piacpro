/* PiacPro service worker — CSAK web-push.
 * Szándékosan nincs fetch-kezelő és nincs cache: az oldal mindig a
 * hálózatról töltődik, elavult verzió nem ragadhat be. A regisztráció
 * csak a felhasználó kifejezett push-bekapcsolásakor történik
 * (src/lib/pushClient.ts), automatikusan sosem.
 */

function safeInternalPath(path) {
  if (typeof path !== 'string') return '/';
  if (!path.startsWith('/') || path.startsWith('//') || path.length > 500) return '/';
  if (/[\\\u0000-\u001f\u007f]/.test(path)) return '/';
  return path;
}

self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  // Régi SW-verziók esetleges cache-eit aktiváláskor ürítjük: ez a
  // worker szándékosan nem cache-el, elavult asset nem ragadhat be.
  event.waitUntil(
    self.caches.keys()
      .then((keys) => Promise.all(keys.map((key) => self.caches.delete(key))))
      .catch(() => null)
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('push', (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === 'string' && data.title ? data.title.slice(0, 200) : 'PiacPro';
  const body = typeof data.body === 'string' ? data.body.slice(0, 500) : '';
  const urlPath = safeInternalPath(data.url_path);
  event.waitUntil(
    self.registration.showNotification(title, {
      body,
      tag: typeof data.tag === 'string' && data.tag ? data.tag.slice(0, 120) : undefined,
      icon: '/icon-192.png',
      badge: '/favicon-96x96.png',
      lang: 'hu',
      data: { url_path: urlPath },
    }),
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const urlPath = safeInternalPath(event.notification.data && event.notification.data.url_path);
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then((clients) => {
        for (const client of clients) {
          if (new URL(client.url).origin === self.location.origin && 'focus' in client) {
            return Promise.resolve(client.navigate(urlPath))
              .catch(() => null)
              .then(() => client.focus())
              .catch(() => self.clients.openWindow(urlPath));
          }
        }
        return self.clients.openWindow(urlPath);
      }),
  );
});
