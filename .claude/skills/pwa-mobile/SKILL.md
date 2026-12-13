---
name: pwa-mobile
description: "Making Snack Deal Finder an installable, reliable PWA on iPhone and Android: manifest, icons, service worker caching, offline behavior, install prompts and Web Push price alerts. Use for any install, offline, caching or push work."
user-invocable: false
---

# PWA and mobile

- **Manifest** (`manifest.webmanifest`): `name`, `short_name`, `start_url`, `scope`, `display: "standalone"`, `theme_color`, `background_color`, icons **192 and 512 px** (plus a maskable icon), and `prefer_related_applications: false`. Serve over HTTPS.
- **iOS:** add `apple-touch-icon` (180 px) and the `apple-mobile-web-app-*` meta tags. Install is **Share → Add to Home Screen** (there is no install prompt), so show a short how-to.
- **Android/Chrome:** listen for `beforeinstallprompt` and offer an install button.
- **Service worker** (`sw.js`): precache the app shell; network-first for `/api` GET requests with a cached fallback marked "last updated"; **never cache** `/api/auth/*`, `/api/me`, chat, approve, any non-200 or other POST responses, and cache only an allow-list of read routes. **Clear the data cache on logout, login and any 401.** Version the cache and clean up old caches on activate.
- **Offline:** show the last known prices with their age, and queue owner price entries for sync.
- **Web Push:** VAPID keys (private key only in Functions). On **iOS, push works only for Home Screen apps and only after a user gesture** (iOS 16.4+). Ask for permission from a clear "Turn on price alerts" button, never on load. Store subscriptions in Blobs `push`.
- Test on a real iPhone (Safari) and a real Android phone (Chrome).

Details: `docs/04-pwa-installability.md`.
