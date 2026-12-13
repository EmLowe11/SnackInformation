# Knowledge: pwa-mobile-expert

Read every file here before you answer. Prefer it over memory.

- `docs/mdn-making-pwas-installable.md`: manifest members, HTTPS, install UI, which browsers install
- `docs/mdn-caching.md`: cache first, stale-while-revalidate, network first, and our plan
- `docs/webdev-pwa-installation.md`: no install prompt on iOS, apple-touch-icon, standalone only, WebAPK
- `docs/webkit-web-push-ios.md`: Web Push on iPhone needs Home Screen install and a user tap
- `examples/app/`: manifest, page, app script and service worker
- `examples/check-manifest.mjs`: installability check (`node check-manifest.mjs`)
- `examples/offline-test.mjs`: Playwright + Chromium proves the app and last prices work offline (`node offline-test.mjs`)
