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

Design: `docs/adr/0003-supabase-auth.md` §3 and §4 (Supabase Auth, session in
HttpOnly cookies set by Netlify Functions).

- **Every state-changing `/api/*` function** (POST, PUT, PATCH, DELETE): reject
  if `Sec-Fetch-Site` is `cross-site` (or `same-site`, since we have no sibling
  sites); if the header is missing, require `Origin` to equal the site's own
  origin (Netlify's `URL` env var). Then check the access token and role.
  See `examples/request-guards.mjs`.
- **Cookies:** the access cookie `__Host-sb-access` is `SameSite=Lax` (so the
  first page load after the Google redirect is signed in); the refresh cookie
  `__Secure-sb-refresh` is `HttpOnly; Secure; SameSite=Strict; Path=/api/auth`.
  `Lax` cookies ride along on cross-site top-level GETs, so SameSite is only
  defense in depth: the Origin / Fetch Metadata check is the CSRF control.
- **GET never changes app state.** Only `/api/auth/confirm` and
  `/api/auth/callback` act on a GET, and they only sign the browser in (the
  token hash or the PKCE verifier is the proof). The guard skips GET, so a
  GET that changed data would bypass it.
- Approve also needs a per-proposal nonce and MFA step-up (ADR 0003 §8).
