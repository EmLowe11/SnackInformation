# Playwright: emulation

Source: https://playwright.dev/docs/emulation (fetched 2026-12)
Related: https://playwright.dev/docs/api/class-page#page-emulate-media

- **Devices:** `devices['iPhone 13']`, `devices['Pixel 7']` etc. set user agent,
  screen size, viewport, `deviceScaleFactor`, `isMobile` and `hasTouch`. In a
  config: `use: { ...devices['iPhone 13'] }`; in a script:
  `browser.newContext({ ...devices['iPhone 13'] })`.
- **Viewport:** `viewport: { width, height }`; `page.setViewportSize()`.
- **isMobile:** takes the meta viewport tag into account and enables touch
  events. (Not supported in Firefox.)
- **Locale and time zone:** `locale: 'en-US'`, `timezoneId: 'America/New_York'`.
- **Permissions:** `permissions: ['notifications']`, or
  `context.grantPermissions(['notifications'], { origin })`.
- **Geolocation:** `geolocation: { latitude, longitude }` plus the
  `'geolocation'` permission.
- **Color scheme and media:** `colorScheme: 'dark'`, `reducedMotion: 'reduce'`,
  `forcedColors: 'active'`, `contrast: 'more'`, or `page.emulateMedia({...})`.
- **Offline:** `offline: true` or `context.setOffline(true)`.
- **JavaScript off:** `javaScriptEnabled: false`.

## Our test matrix

| Project | Settings | Why |
|---|---|---|
| iPhone | `devices['iPhone 13']`, WebKit | Owner's phone in the store |
| Android | `devices['Pixel 7']`, Chromium | Second platform |
| Dark + reduced motion | `colorScheme: 'dark'`, `reducedMotion: 'reduce'` | Glass must stay readable, no motion |
| Offline | `context.setOffline(true)` after first load | Shell and last prices must show |

In this cloud container only Chromium is installed; WebKit runs in CI. Device
emulation is not a real iPhone: Web Push and Add to Home Screen need a real
device check before release.
