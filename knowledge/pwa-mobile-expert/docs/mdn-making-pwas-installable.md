# MDN: Making PWAs installable

Source: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable (fetched 2026-12)
Related: https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Manifest

## Requirements

- A web app manifest linked from every page:
  `<link rel="manifest" href="/manifest.webmanifest">`.
- Served over **HTTPS** (or `localhost` / `127.0.0.1` for testing): a secure
  context.
- Chromium browsers also require these manifest members:
  - `name` or `short_name`
  - `icons` including a **192×192** and a **512×512** icon
  - `start_url`
  - `display` and/or `display_override`
  - `prefer_related_applications` absent or `false`
- `id` is recommended so the app keeps one identity even if `start_url`
  changes.

## Install UI

- Browsers show their own install UI when the app qualifies.
- MDN now documents an `<install>` element and `Navigator.install()` for an
  in-page install button, with the `beforeinstallprompt` event as the
  fallback where those aren't supported. Feature-detect each one.

## Where install works

- iOS/iPadOS 16.4+: "Add to Home Screen" from the **Share** menu in Safari,
  and also in Chrome, Edge, Firefox and Orion on iOS.
- Android: Chrome (with Google Mobile Services) and Samsung Internet on
  Samsung devices make a WebAPK (a real installed app).
