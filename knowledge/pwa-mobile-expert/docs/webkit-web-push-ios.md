# WebKit: Web Push for web apps on iOS and iPadOS

Source: https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ (iOS 16.4, fetched 2026-12)

- Web Push on iPhone and iPad works **only for web apps added to the Home
  Screen**, not in a Safari tab.
- It uses the standard Push API, Notifications API and service workers.
- The permission request must come from a **direct user interaction** (a tap
  on a button such as "Turn on price alerts"). Asking on page load fails.
- If you restrict outbound hosts on your server, allow `*.push.apple.com`.
- The **Badging API** (`navigator.setAppBadge`) is supported for Home Screen
  web apps.
- Home Screen web apps support the manifest `id` member.
- iOS prefers `apple-touch-icon` over manifest icons; without one it shows a
  monogram.

## For our price alerts

1. Detect iPhone not installed → show "Add to Home Screen first" steps.
2. Installed → show a "Turn on price alerts" button; on tap call
   `Notification.requestPermission()` then `pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })`.
3. Send the subscription to `/api/push/subscribe`; the server sends with
   VAPID keys from env vars.
