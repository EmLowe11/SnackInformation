# web.dev Learn PWA: Installation

Source: https://web.dev/learn/pwa/installation (fetched 2026-12)

- Installed PWAs get their own window, icon and app-switcher entry.
- Browsers check installability on their own; the check can take a few
  seconds after load.
- **iOS and iPadOS have no install prompt.** Users install from the Share
  menu → "Add to Home Screen". Show a short how-to on iPhone instead of a
  button that does nothing.
- iOS uses the `apple-touch-icon` link for the home screen icon.
- On iOS only `standalone` display is supported for installed apps
  (`minimal-ui` falls back to a browser shortcut).
- On Android, Chrome makes a **WebAPK**: the app shows in the app drawer and
  Android settings like a native app.
