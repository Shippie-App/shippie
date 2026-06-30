/**
 * The Cannon service worker. Keeps the app shell available offline without
 * ever serving a stale build: documents and the API go network-first; hashed
 * immutable assets (Vite `assets/`, fonts) are cache-first.
 */
const CACHE = 'cannon-v4-2026-06-25-verified-title';

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window', includeUncontrolled: true }))
      .then((clients) => {
        const scopePath = new URL(self.registration.scope).pathname;
        return Promise.all(
          clients.map((client) => {
            const url = new URL(client.url);
            if (url.origin !== self.location.origin || !url.pathname.startsWith(scopePath)) return undefined;
            if (typeof client.navigate !== 'function') return undefined;
            return client.navigate(client.url).catch(() => undefined);
          }),
        );
      }),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.includes('/api/')) return;

  const immutable = /\/(assets|fonts)\//.test(url.pathname);

  if (immutable) {
    event.respondWith(
      caches.match(event.request).then(
        (hit) =>
          hit ??
          fetch(event.request).then((res) => {
            const copy = res.clone();
            caches.open(CACHE).then((c) => c.put(event.request, copy));
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(event.request.mode === 'navigate' ? new Request(event.request, { cache: 'reload' }) : event.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(event.request, copy));
        return res;
      })
      .catch(() => caches.match(event.request)),
  );
});
