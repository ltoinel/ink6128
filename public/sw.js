/**
 * Ink6128's service worker: keeps the page, the ROMs and the games so the
 * emulator starts without a network. Pages come from the network first, so a
 * new deployment is seen at once (an old page would ask for scripts that no
 * longer exist), and from the cache offline. Every other file is served from
 * the cache at once and refreshed in the background (stale-while-revalidate).
 * llms.txt and llms-full.txt are for crawlers: they are neither precached nor
 * kept, and always come from the network.
 */
const CACHE = 'ink6128-v4';
/** Files for crawlers, left to the network. */
const NOT_CACHED = /\/llms(?:-full)?\.txt$/;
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
  './disks/index.json',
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
  const own = urls.filter((url) => {
    const address = new URL(url);
    return address.origin === self.location.origin && !NOT_CACHED.test(address.pathname);
  });
  event.waitUntil(caches.open(CACHE).then((cache) => Promise.allSettled(own.map((url) => cache.add(url)))));
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || NOT_CACHED.test(url.pathname))
    return;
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
