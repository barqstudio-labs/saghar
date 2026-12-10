/* صغّر — service worker. Cache names carry the saghar- prefix so other apps on this origin are untouched. */
const PREFIX = 'saghar-';
const VERSION = 'v12';
const SHELL = PREFIX + 'shell-' + VERSION;
const RUNTIME = PREFIX + 'runtime-' + VERSION;
const LOCALES = ['/saghar/ar-EG/', '/saghar/en-US/'];
const SHELL_FILES = [
  '/saghar/',
  '/saghar/ar-EG/',
  '/saghar/en-US/',
  '/saghar/manifest.webmanifest',
  '/saghar/icon.svg'
];
/* محرّكات الضغط: مسارات ثابتة (مش متجزّأة)، فتنزيلها وقت التثبيت آمن */
const CODEC_FILES = [
  '/saghar/codecs/avif/index.browser.mjs',
  '/saghar/codecs/avif/wasm/avif-enc/avif_enc.js',
  '/saghar/codecs/avif/wasm/avif-enc/avif_enc.wasm',
  '/saghar/codecs/gif/index.browser.mjs',
  '/saghar/codecs/imagequant/index.browser.mjs',
  '/saghar/codecs/imagequant/wasm/imagequant/imagequant.js',
  '/saghar/codecs/imagequant/wasm/imagequant/imagequant.wasm',
  '/saghar/codecs/mozjpeg/index.browser.mjs',
  '/saghar/codecs/mozjpeg/wasm/mozjpeg-enc/mozjpeg_enc.js',
  '/saghar/codecs/mozjpeg/wasm/mozjpeg-enc/mozjpeg_enc.wasm',
  '/saghar/codecs/oxipng/index.browser.mjs',
  '/saghar/codecs/oxipng/wasm/oxipng/squoosh_oxipng.js',
  '/saghar/codecs/oxipng/wasm/oxipng/squoosh_oxipng_bg.wasm',
  '/saghar/wasm/gif.wasm'
];

function notifyOffline() {
  self.clients.matchAll({ includeUncontrolled: true, type: 'window' })
    .then((list) => list.forEach((client) => client.postMessage({ type: 'saghar-assets-offline' })))
    .catch(() => {});
}

async function put(cache, url) {
  try {
    const response = await fetch(new Request(url, { cache: 'reload' }));
    if (!response || !response.ok) return null;
    /* الكلون قبل cache.put: put بيقرا الجسم، وأي قراءة بعده بترجع فاضي. */
    const copy = response.clone();
    await cache.put(url, response);
    return copy;
  } catch (e) {
    return null;
  }
}

/* يجمع كل ملفات _next/static اللي الصفحة محتاجاها، وبعدين الـworker chunks:
   قوائم الـworker مكتوبة جوه الـpage chunk نفسه، مش في الـHTML. */
async function precacheChunks(cache) {
  const seen = new Set();
  const queue = [];
  const add = (url) => { if (!seen.has(url)) { seen.add(url); queue.push(url); } };
  for (const page of LOCALES) {
    let text = '';
    try {
      const hit = await cache.match(page);
      text = hit ? await hit.clone().text() : '';
      if (!text) {
        const fresh = await fetch(new Request(page, { cache: 'reload' }));
        text = await fresh.clone().text();
        await cache.put(page, fresh);
      }
    } catch (e) { /* الصفحة نفسها فشلت: نكمّل باللي معانا */ }
    for (const m of text.matchAll(/\/saghar\/_next\/static\/[A-Za-z0-9_./-]+/g)) add(m[0]);
  }
  while (queue.length) {
    const url = queue.shift();
    const response = await put(cache, url);
    if (!response || !url.endsWith('.js')) continue;
    let body = '';
    try { body = await response.text(); } catch (e) { continue; }
    for (const m of body.matchAll(/static\/chunks\/[A-Za-z0-9_.-]+\.(?:js|css)/g)) add('/saghar/_next/' + m[0]);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    for (const file of SHELL_FILES) await put(cache, file);
    await precacheChunks(cache);
    await Promise.all(CODEC_FILES.map((file) => put(cache, file)));
    await self.skipWaiting();
  })());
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
          caches.open(SHELL).then((cache) => cache.put(request, copy)).catch(() => {});
          return response;
        })
        .catch(() => caches.match(request)
          .then((hit) => hit || caches.match('/saghar/ar-EG/'))
          .then((hit) => hit || new Response('', { status: 504, statusText: 'offline' })))
    );
    return;
  }

  const isAsset = url.pathname.startsWith('/saghar/_next/static/') ||
    url.pathname.startsWith('/saghar/codecs/') ||
    /\.(?:css|mjs|js|woff2?|png|jpe?g|svg|webp|avif|gif|wasm)$/.test(url.pathname);

  if (!isAsset) return;

  /* ignoreSearch: سكربت الـworker بيتطلب بباراميترات (?params= أو #params=)
     والنسخة المتكاشة من غيرها — من غير ignoreSearch ما بتطابقش ويفضل معلّق أوفلاين. */
  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(RUNTIME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => {
          notifyOffline();
          return new Response('', { status: 504, statusText: 'offline' });
        });
    })
  );
});
