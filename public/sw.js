/**
 * Ink6128's service worker: keeps the page, the ROMs and the games so the
 * emulator starts without a network. Pages come from the network first, so a
 * new deployment is seen at once (an old page would ask for scripts that no
 * longer exist), and from the cache offline. Every other file is served from
 * the cache at once and refreshed in the background (stale-while-revalidate).
 */
const CACHE = 'ink6128-v3';
const SHELL = [
  './',
  './index.html',
  // The language pages, so each language also starts offline.
  './fr/',
  './es/',
  './de/',
  './it/',
  './pt/',
  './manifest.webmanifest',
  './logo.svg',
  './icons/icon-192.png',
  './roms/cpc6128.rom',
  './roms/amsdos.rom',
  './games/index.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => Promise.allSettled(SHELL.map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

/** The page sends the files it loaded before the worker took over. */
self.addEventListener('message', (event) => {
  const urls = event.data?.cache;
  if (!Array.isArray(urls)) return;
  const own = urls.filter((url) => new URL(url).origin === self.location.origin);
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.allSettled(own.map((url) => cache.add(url)))));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    event.respondWith(
      caches.open(CACHE).then((cache) =>
        fetch(request)
          .then((response) => {
            if (response.ok) void cache.put(request, response.clone());
            return response;
          })
          .catch(async () => (await cache.match(request, { ignoreSearch: true })) ?? Response.error()),
      ),
    );
    return;
  }
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(request);
      const fresh = fetch(request)
        .then((response) => {
          if (response.ok) void cache.put(request, response.clone());
          return response;
        })
        .catch(() => cached ?? Response.error());
      if (cached) {
        event.waitUntil(fresh.then(() => undefined));
        return cached;
      }
      return fresh;
    }),
  );
});
