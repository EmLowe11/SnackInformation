# MDN: Caching (service worker strategies)

Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Caching (fetched 2026-12)

- The service worker is installed and activated even if the user never
  installs the PWA.
- **Cache first:** precache some resources at install, then serve those from
  the cache and fall back to the network. Drawback: once cached, a response
  isn't refreshed until a new service worker version is installed.
- **Cache first with cache refresh** ("stale while revalidate"): answer from
  the cache, but always also fetch from the network and put the fresh copy in
  the cache for next time (`cache.put(request, networkResponse.clone())`).
  MDN's example applies it to everything except JSON.
- **Network first:** try the network, fall back to the cache when offline.
  Use for data that must be current.
- Open caches with `caches.open(name)`; version the name (`MyCache_1`) and
  delete old caches in the `activate` event.

## Our plan

| What | Strategy |
|---|---|
| App shell (HTML, CSS, JS, icons) | Precache at install, cache first, new cache name per release |
| `GET /api/catalog`, `/api/prices` | Network first, fall back to the last cached copy, and show "Offline: prices from {time}" |
| `POST` / anything with the session | Never cached |
| Claude / deal search | Never cached; needs network |
