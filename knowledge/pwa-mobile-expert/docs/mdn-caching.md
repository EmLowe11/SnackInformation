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
| `GET /api/catalog`, `/api/prices`, `/api/history` (allow-list) | Network first, fall back to the last cached copy only when the network fails, and show "Offline: prices from {time}". Store **only a 200** without `Cache-Control: no-store` or `private` |
| `/api/auth/*` and `/api/me` | **Never cached**, in any status. Deny wins over the allow-list |
| Any other `/api/*` route (Agent Console, jobs, approve) | Never cached (not on the allow-list) |
| `POST` / anything with the session | Never cached |
| Claude / deal search | Never cached; needs network |

### Clearing the data cache (login is Supabase Auth with HttpOnly cookies, ADR 0003)

The cache key is the URL, not the cookie, so a cached copy would be shown to
whoever opens the app next on that phone. The data cache (`data-v2`) is
therefore emptied:

1. On **logout**: the page sends `{ type: 'logout' }` to the service worker
   (with a `MessageChannel` port, so it waits for the "cleared" reply), and the
   worker also clears on its own when `POST /api/auth/logout` succeeds. Clear
   even if the logout request fails offline.
2. On **login**: the page sends `{ type: 'login' }` (a different person may sign in).
3. On **any `/api/*` response with status 401**, GET or POST: the session ended.
4. A request that started before a clear must not store its answer after it
   (an `epoch` counter in `sw.js`; the late write is skipped or deleted).

When you rename a cache (`data-v1` to `data-v2`), the `activate` step deletes the
old one, which is how the earlier unsafe cache is removed from phones that have it.
This clearing section is **our own rule, not from MDN**: MDN's caching examples
do not cover authenticated data (added after a QA finding, 2026-12-13).
Proof: `examples/offline-test.mjs`.
