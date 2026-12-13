# 04 — Making the app installable on iPhone and Android (PWA)

## Minimum requirements (MDN, "Making PWAs installable")

1. **HTTPS** (Netlify serves every site over HTTPS; `localhost` works for development).
2. **A web app manifest** linked from **every page**:
   `<link rel="manifest" href="/manifest.webmanifest">`
3. Chromium browsers (Chrome, Samsung Internet, Edge) require these manifest members:
   - `name` or `short_name`
   - `icons` with a **192px and a 512px** icon
   - `start_url`
   - `display` and/or `display_override`
   - `prefer_related_applications` must be `false` or absent
4. Recommended: an `id` field.
5. A **service worker is not required to be installable**, but is needed for
   offline use and for push notifications.

## Platform behavior

| Platform | How the user installs | Notes |
|---|---|---|
| **Android, Chrome (with Google Mobile Services) and Samsung Internet** | Browser install prompt / menu; or your own button | Installed as a WebAPK: real launcher entry, app switcher, system settings. `description` and `screenshots` in the manifest appear in the Android install prompt |
| Android, Firefox / Edge / Opera | "Add to Home screen" | Browser-badged shortcut, opens in the browser |
| **iPhone / iPad, iOS 16.4+** | **Share → Add to Home Screen** in Safari, Chrome, Edge, Firefox or Orion | No automatic prompt; show an in-app hint ("Tap Share, then Add to Home Screen") when not already installed |
| iOS 16.3 and earlier | Safari only | |

Custom install button options (MDN): the declarative `<install>` element,
`Navigator.install()`, and as a fallback the older `beforeinstallprompt`
event (Chromium). Feature-detect each; on iOS none of them exist, so show
instructions instead. Detect "already installed" with
`matchMedia('(display-mode: standalone)')` (plus `navigator.standalone` on iOS).

## Push notifications for price-drop alerts

- iOS/iPadOS 16.4+: **Web Push works only for web apps added to the Home
  Screen**, and the permission request must come from a **direct user
  action** (a tap on an "Enable alerts" button). In a normal Safari tab,
  `window.Notification` is undefined. The manifest `display` must be
  `standalone` or `fullscreen`.
- Android Chrome: works in the browser and when installed; still ask only
  after a user tap.
- Server side: generate VAPID keys once; keep the private key in a Netlify
  environment variable (Functions scope); store each `PushSubscription` in
  Blobs; send from the alert function with a Web Push library. Remove
  subscriptions that return 404/410.
- Fallback channel: an in-app "Alerts" list (always), plus optional email.

## Suggested manifest

```json
{
  "id": "/",
  "name": "Royal Replenish Snack Deal Finder",
  "short_name": "Snack Deals",
  "description": "Lowest real cost per unit for snacks and drinks, with profit per item.",
  "start_url": "/?source=pwa",
  "scope": "/",
  "display": "standalone",
  "background_color": "#ffffff",
  "theme_color": "#1f2a44",
  "prefer_related_applications": false,
  "icons": [
    { "src": "/icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "/icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "/icons/icon-maskable-512.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ],
  "screenshots": [
    { "src": "/screenshots/deals-mobile.png", "sizes": "1080x1920", "type": "image/png", "form_factor": "narrow" }
  ]
}
```

Also add for iOS: `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png">`
and `<meta name="theme-color" ...>`. Colors are placeholders; take them from
the Royal Replenish brand files.

## Service worker plan

- Precache the app shell (HTML, CSS, JS, icons) at install; version the cache
  name per deploy and delete old caches on `activate`.
- `/api/*`: **network only** for writes and for anything authenticated
  (never cache Agent Console or approval responses). Deal lists: network
  first, fall back to the last cached copy with a visible "offline — data
  from <time>" banner.
- Cache only an allow-list of read routes, and only a 200 that is not
  `no-store`. **Never** cache `/api/auth/*` or `/api/me`. Empty the data cache
  on logout (page message plus the logout POST), on login, and on any 401, so a
  second person on the same phone never sees the first person's data offline.
  Worked example and test: `knowledge/pwa-mobile-expert/examples/`.
- Netlify: serve `sw.js` and the manifest with `Cache-Control: no-cache` (via
  `_headers` or `netlify.toml`) so updates are picked up.

## Sources

- MDN, Making PWAs installable: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
- MDN, Web app manifest reference: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest
- MDN, Trigger installation from your PWA: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/How_to/Trigger_install_prompt
- WebKit, Web Push for Web Apps on iOS and iPadOS: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/
- web.dev on WebAPKs: https://web.dev/learn/pwa/installation#webapks
