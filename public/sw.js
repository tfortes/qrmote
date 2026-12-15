const CACHE = 'qrmote-c-v1';
const PRECACHE = [
  '/c',
  '/mqtt-ws.js?v=6',
  '/assets/logo.svg',
  '/assets/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

function isCacheableResponse(res, expectedType) {
  if (!res || !res.ok || res.redirected || res.type !== 'basic') return false;
  if (!expectedType) return true;
  return (res.headers.get('content-type') || '').includes(expectedType);
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // 1) Controller shell: normalize /c?t=room/7K4P9X -> /c
  if (url.pathname === '/c' || url.pathname === '/c.html') {
    event.respondWith(staleWhileRevalidate('/c', '/c', 'text/html', event));
    return;
  }

  // 2) Controller dependencies only (leave /, /play, /test, /spec untouched)
  if (
    url.pathname === '/mqtt-ws.js' ||
    url.pathname === '/assets/logo.svg' ||
    url.pathname === '/assets/apple-touch-icon.png' ||
    url.pathname.startsWith('/assets/icon-')
  ) {
    event.respondWith(staleWhileRevalidate(req, req, null, event));
  }
});

async function staleWhileRevalidate(cacheKey, fetchTarget, expectedType, event) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(cacheKey);

  const networkPromise = fetch(fetchTarget).then((res) => {
    if (isCacheableResponse(res, expectedType)) {
      cache.put(cacheKey, res.clone());
    }
    return res;
  });

  if (cached) {
    event.waitUntil(networkPromise.catch(() => {}));
    return cached;
  }
  return networkPromise;
}
