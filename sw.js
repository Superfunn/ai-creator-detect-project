const assets = ["./","./index.html","./manifest.webmanifest","./icons/app-192.png","./icons/app-512.png","./assets/c2pa_bg-BPIkvaeY.wasm","./assets/index-DepVFJuT.css","./assets/index-Bb3qYD1B.js","./assets/credentials-D_C0V8f1.js","./assets/ocr-C-1VKWV6.js","./ocr/worker.min.js","./ocr/eng.traineddata.gz","./ocr/chi_tra.traineddata.gz","./ocr/tesseract-core-lstm.wasm","./ocr/tesseract-core-lstm.wasm.js","./ocr/tesseract-core-simd-lstm.wasm","./ocr/tesseract-core-simd-lstm.wasm.js","./ocr/tesseract-core-simd.wasm","./ocr/tesseract-core-simd.wasm.js","./ocr/tesseract-core.wasm","./ocr/tesseract-core.wasm.js"];
const scope = self.registration.scope;
const cachePrefix = 'creator:' + scope + ':';
const cacheName = cachePrefix + "b67ddbefaf568a727b2877a3c357e319cfb999fc9ed9a9010fa50c934c7e0b7a";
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
