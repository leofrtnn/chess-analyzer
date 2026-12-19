/*
 * NeuilleChess service worker: the site opens without network once visited, and can be installed as an app.
 * - pages: network first, the saved copy when offline;
 * - the site's own files (stamped or hashed names, images, Stockfish): from the cache, fetched once;
 * - anything from another site (Chess.com, the shared database): never cached here, always the network.
 * __VERSION__ and __FILES__ are filled in by scripts/build.mjs.
 */
const VERSION = '__VERSION__';
const CACHE = `neuillechess-${VERSION}`;
const FILES = __FILES__;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).catch(() => undefined));
});
self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('neuillechess-') && k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener('message', (e) => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  if (req.mode === 'navigate' || url.pathname.endsWith('/config.json')) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        if (res.ok) (await caches.open(CACHE)).put(req.mode === 'navigate' ? './' : req, res.clone());
        return res;
      } catch {
        return (await caches.match(req.mode === 'navigate' ? './' : req)) ?? (await caches.match('index.html')) ?? Response.error();
      }
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const res = await fetch(req);
    if (res.ok && res.type === 'basic') (await caches.open(CACHE)).put(req, res.clone());
    return res;
  })());
});
