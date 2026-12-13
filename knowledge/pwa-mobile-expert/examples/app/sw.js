// App shell: cache first. Price data: network first, cached copy when offline.
const SHELL = 'shell-v1';
const DATA = 'data-v1';
const SHELL_FILES = ['/', '/index.html', '/app.js', '/manifest.webmanifest'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (![SHELL, DATA].includes(k)) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;                      // never cache writes
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    e.respondWith((async () => {
      try {
        const res = await fetch(req);
        (await caches.open(DATA)).put(req, res.clone());
        return res;
      } catch {
        const hit = await caches.match(req);
        if (!hit) throw new Error('offline');
        const h = new Headers(hit.headers); h.set('x-from-cache', '1');
        return new Response(await hit.blob(), { status: hit.status, headers: h });
      }
    })());
    return;
  }
  e.respondWith(caches.match(req).then((hit) => hit ?? fetch(req)));
});
