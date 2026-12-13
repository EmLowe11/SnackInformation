# Knowledge: pwa-mobile-expert

Read every file here before you answer. Prefer it over memory.

- `docs/mdn-making-pwas-installable.md`: manifest members, HTTPS, install UI, which browsers install
- `docs/mdn-caching.md`: cache first, stale-while-revalidate, network first, our plan, and the rules for clearing the data cache on logout and 401
- `docs/webdev-pwa-installation.md`: no install prompt on iOS, apple-touch-icon, standalone only, WebAPK
- `docs/webkit-web-push-ios.md`: Web Push on iPhone needs Home Screen install and a user tap
- `examples/app/`: manifest, page, app script and service worker. `sw.js` caches only an allow-list of 200 data responses, never `/api/auth/*` or `/api/me`, and clears them on logout, login and any 401
- `examples/check-manifest.mjs`: installability check (`node check-manifest.mjs`)
- `examples/offline-test.mjs`: Playwright + Chromium proves the app and last prices work offline, and that auth data is never cached and everything is gone after logout or a 401 (`NODE_PATH=/opt/node-tools/node_modules node offline-test.mjs`)

## Rules that must not be broken

- Never cache `/api/auth/*`, `/api/me`, any non-200, any `no-store` response, or any route not on the allow-list.
- Clear the data cache on logout, on login and on every 401. Do not rely on the page alone: the service worker also clears when the logout POST succeeds.
- Changing the cache logic means bumping the cache names, so old phones drop the old cache.
- On a real iPhone after any change: log in, open prices, log out, turn on Airplane Mode, reopen the Home Screen app. It must show no prices and no user data.
