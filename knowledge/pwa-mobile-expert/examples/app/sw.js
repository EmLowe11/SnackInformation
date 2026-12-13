// App shell: cache first. Price data: network first, cached copy when offline.
//
// Privacy rules for the data cache (the phone may be shared or handed on):
//  1. Only an allow-list of read-only data paths is ever cached (CACHEABLE_API).
//  2. /api/auth/* and /api/me are NEVER cached (NEVER_CACHE wins over the allow-list).
//  3. Only a 200 response is cached. A 401, 403, 500 and so on are never stored,
//     and a response with Cache-Control no-store or private is never stored.
//  4. The data cache is emptied on logout (page message or a successful
//     POST /api/auth/logout), on login (a different person may sign in), and
//     whenever ANY /api/ response is 401 (the session ended).
//  5. A request that was already in flight when the cache was cleared cannot
//     write into it afterwards (the epoch counter below).
// The offline copy is served only when the network itself fails, never for a 401.
const SHELL = 'shell-v2';   // bumped from v1 so the old, unsafe data-v1 cache is deleted on update
const DATA = 'data-v2';
const SHELL_FILES = ['/', '/index.html', '/app.js', '/manifest.webmanifest'];
// ASSUMPTION: /api/history is the price-history route; confirm names with app-engineer.
const CACHEABLE_API = ['/api/catalog', '/api/prices', '/api/history'];
const NEVER_CACHE = /^\/api\/(me|auth)(\/|$)/;

let epoch = 0; // bumped by every clear; a fetch that started before a clear must not cache

const isCacheable = (path) =>
  !NEVER_CACHE.test(path) && CACHEABLE_API.some((p) => path === p || path.startsWith(p + '/'));

async function clearData() {
  epoch++;
  await caches.delete(DATA);
}

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, DATA].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

// The page tells us when the person logs out or logs in. It may pass a MessageChannel
// port so it can wait until the cache is really gone before it navigates.
self.addEventListener('message', (e) => {
  const type = e.data && e.data.type;
  if (type !== 'logout' && type !== 'login') return;
  e.waitUntil(clearData().then(() => e.ports[0]?.postMessage({ type: 'cleared' })));
});

async function handleApi(req, url) {
  const started = epoch;
  const cacheable = req.method === 'GET' && isCacheable(url.pathname);
  let res;
  try {
    res = await fetch(req);
  } catch (err) {
    if (cacheable) {
      const hit = await caches.match(req, { cacheName: DATA }); // does not create the cache
      if (hit) {
        const h = new Headers(hit.headers); h.set('x-from-cache', '1');
        return new Response(await hit.blob(), { status: hit.status, headers: h });
      }
    }
    throw err; // offline and nothing saved
  }
  if (res.status === 401) {
    await clearData();                                       // session ended: forget everything
  } else if (req.method === 'POST' && url.pathname === '/api/auth/logout' && res.ok) {
    await clearData();                                       // backup for the page message
  } else if (cacheable && res.status === 200 && started === epoch &&
             !/no-store|private/i.test(res.headers.get('cache-control') ?? '')) {
    const cache = await caches.open(DATA);
    await cache.put(req, res.clone());
    if (started !== epoch) await cache.delete(req);         // a clear happened while we were storing
  }
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) {                    // every method, so a 401 on a POST is seen too
    e.respondWith(handleApi(req, url));
    return;
  }
  if (req.method !== 'GET') return;                          // never cache writes
  e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
});
