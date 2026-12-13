# OWASP: Cross-Site Request Forgery Prevention Cheat Sheet (key points)

Source: https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html (fetched 2026-12)

- XSS can defeat every CSRF defense. Prevent XSS first.
- Check whether your framework already has CSRF protection before building one.
- Stateful apps: the synchronizer token pattern. Stateless apps: the **signed**
  double-submit cookie (tied to the session). The naive double-submit cookie
  is discouraged.
- API-only sites without `<form>` posts can use **custom request headers**:
  requests with custom headers are subject to the same-origin policy.
- Implement at least one defense-in-depth measure. `SameSite` cookies help
  but are not enough alone.

## Fetch Metadata

- `Sec-Fetch-Site` is the main signal: `same-origin`, `same-site`,
  `cross-site` or `none`.
- Policy: if `Sec-Fetch-Site` is present, reject unsafe methods (POST, PUT,
  PATCH, DELETE) when it is `cross-site`.
- Supported in all modern browsers including Safari 16.4+ and iOS/Android
  webviews (over 98% coverage). Some old browsers don't send it, so a
  **fallback to checking `Origin` (or `Referer`) is mandatory**.
- Ignore values not in the spec (forward compatibility).

## For Snack Deal Finder

Every state-changing `/api/*` function: reject if `Sec-Fetch-Site` is
`cross-site` (or `same-site`, since we have no sibling sites); if the header
is missing, require `Origin` to equal the site's own origin (Netlify's `URL`
env var). Also require the session cookie (`SameSite=Strict`). See
`examples/request-guards.mjs`.
