// Snack Deal Finder service worker. The build stamps the version and precache list.
const VERSION = '__BUILD_VERSION__';
const PRECACHE = __PRECACHE__;
const SHELL = `shell-${VERSION}`;
const DATA = 'data-v1';
// Last saved deals for offline use: these GETs only (network first, cache fallback).
const DATA_ROUTES = [/^\/api\/deals(\?|$)/, /^\/api\/favorites$/, /^\/api\/history\/[^/]+$/];
// Never cached: auth, me, the Console, settings and anything else.

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll(PRECACHE.filter((p) => !p.startsWith('/console/') && p !== '/agents.html'))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('shell-') && k !== SHELL).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('message', (e) => {
  if (e.data && e.data.type === 'clear-data') e.waitUntil(caches.delete(DATA));
});

async function dataRequest(req) {
  try {
    const res = await fetch(req);
    if (res.status === 401 || res.status === 403) { await caches.delete(DATA); return res; }
    const cc = res.headers.get('cache-control') || '';
    if (res.ok && !/no-store/.test(cc)) {
      const c = await caches.open(DATA);
      await c.put(req, res.clone());
    }
    return res;
  } catch {
    const hit = await caches.match(req, { cacheName: DATA });
    if (!hit) return new Response(JSON.stringify({ error: 'offline' }), { status: 503, headers: { 'Content-Type': 'application/json', 'x-sdf-offline': '1' } });
    const h = new Headers(hit.headers);
    h.set('x-sdf-offline', '1');
    return new Response(hit.body, { status: hit.status, headers: h });
  }
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) {
    if (DATA_ROUTES.some((r) => r.test(url.pathname + url.search))) e.respondWith(dataRequest(req));
    return;
  }
  if (url.pathname.startsWith('/console/') || url.pathname === '/agents.html' || url.pathname === '/login.html') return;
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(async () => (await caches.match(url.pathname === '/' ? '/index.html' : url.pathname, { cacheName: SHELL })) || caches.match('/offline.html', { cacheName: SHELL })));
    return;
  }
  e.respondWith(caches.match(req, { cacheName: SHELL }).then((hit) => hit || fetch(req)));
});
