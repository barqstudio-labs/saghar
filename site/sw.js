/* صغّر — service worker. Cache names carry the saghar- prefix so other apps on this origin are untouched. */
const PREFIX = 'saghar-';
const VERSION = 'v2';
const SHELL = PREFIX + 'shell-' + VERSION;
const RUNTIME = PREFIX + 'runtime-' + VERSION;
const SHELL_FILES = [
  '/saghar/',
  '/saghar/ar-EG/',
  '/saghar/en-US/',
  '/saghar/manifest.webmanifest',
  '/saghar/icon.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL).then((cache) => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key.startsWith(PREFIX) && key !== SHELL && key !== RUNTIME)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith('/saghar/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone();
          caches.open(SHELL).then((cache) => cache.put(request, copy));
          return response;
        })
        .catch(() => caches.match(request).then((hit) => hit || caches.match('/saghar/ar-EG/')))
    );
    return;
  }

  const isAsset = url.pathname.startsWith('/saghar/_next/static/') ||
    /\.(?:css|js|woff2?|png|jpe?g|svg|webp|avif|gif|wasm)$/.test(url.pathname);

  if (!isAsset) return;

  event.respondWith(
    caches.match(request).then((hit) => {
      if (hit) return hit;
      return fetch(request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(RUNTIME).then((cache) => cache.put(request, copy));
        }
        return response;
      });
    })
  );
});
