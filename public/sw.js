/**
 * Ink6128's service worker: keeps the page, the ROMs and the games so the
 * emulator starts without a network. Pages come from the network first, so a
 * new deployment is seen at once (an old page would ask for scripts that no
 * longer exist), and from the cache offline. So does the data that must be
 * fresh: the disc list (disks/index.json), a disc's labels (*.sym.json) and the
 * BASIC examples (basic/index.json), so a new disc shows on the first visit
 * after it is deployed. Every other file is served from the cache at once and
 * refreshed in the background (stale-while-revalidate).
 * llms.txt and llms-full.txt are for crawlers: they are neither precached nor
 * kept, and always come from the network.
 *
 * Each build has its own cache: the build writes its id in BUILD and the
 * page's bundled assets in ASSETS (scripts/service-worker.ts). The new worker
 * precaches them with the shell, so the new page starts offline even when its
 * files were first fetched through the old worker, and deletes the caches of
 * the builds before it when it takes over, so old assets do not pile up.
 */
const BUILD = 'dev';
/** The page's hashed scripts, styles and audio worklet (none in development). */
const ASSETS = [];
const CACHE_PREFIX = 'ink6128-';
const CACHE = `${CACHE_PREFIX}${BUILD}`;
/** Files for crawlers, left to the network. */
const NOT_CACHED = /\/llms(?:-full)?\.txt$/;
/** Data that must be fresh: from the network first, from the cache offline. */
const FRESH = /\.json$/;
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
      .then((cache) => Promise.allSettled([...SHELL, ...ASSETS].map((url) => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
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
  if (request.mode === 'navigate' || FRESH.test(url.pathname)) {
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
