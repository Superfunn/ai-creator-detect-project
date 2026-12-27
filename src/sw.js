const assets = BUILD_ASSETS;
const scope = self.registration.scope;
const cachePrefix = 'creator:' + scope + ':';
const cacheName = cachePrefix + BUILD_VERSION;
const essential = assets.filter(path => !path.startsWith('./ocr/') && !/\.(?:wasm)$|\/(?:ocr|credentials)-/.test(path));
const localAssets = new Set(assets.map(path => new URL(path, scope).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(cacheName).then(cache => cache.addAll(essential)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys
    .filter(key => key.startsWith(cachePrefix) && key !== cacheName)
    .map(key => caches.delete(key)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(scope)) return;
  if (request.mode === 'navigate') {
    event.respondWith(caches.open(cacheName).then(async cache => (await cache.match('./index.html')) ?? fetch(request)));
  } else if (localAssets.has(request.url)) {
    event.respondWith(caches.open(cacheName).then(async cache => {
      const hit = await cache.match(request).catch(() => undefined);
      if (hit) return hit;
      const response = await fetch(request);
      if (response.ok) {
        try {
          await cache.put(request, response.clone());
        } catch {
          // A full or unavailable cache must not interrupt analysis.
        }
      }
      return response;
    }, () => fetch(request)));
  }
});
