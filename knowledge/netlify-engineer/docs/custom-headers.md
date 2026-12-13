# Netlify: custom headers

Source: https://docs.netlify.com/manage/routing/headers/ (fetched 2026-12)

- Set headers in a `_headers` file in the publish directory, or with
  `[[headers]]` blocks in `netlify.toml`.
- Each rule has a path pattern (`for = "/*"`) and header values.
- **Custom headers don't apply to responses from Netlify Functions.** Set
  security headers on function responses in the function code.
- Netlify ignores some headers in these rules, including `Set-Cookie`. Set
  cookies from a function.

## Our headers for the static app

`Content-Security-Policy` (self only, no inline script),
`Strict-Transport-Security`, `Cross-Origin-Opener-Policy: same-origin`,
`X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (camera on for barcode scan only if the owner wants it),
`X-Frame-Options: DENY`. `sw.js` gets `Cache-Control: no-cache` so updates
reach phones.

## Added 2026-12-13 (N17)

- **HSTS:** `Strict-Transport-Security: max-age=31536000; includeSubDomains`.
  Netlify already serves `*.netlify.app` over HTTPS; the header matters most
  for a **custom domain**. Add `; preload` only after the owner confirms every
  subdomain is HTTPS-only (preload is hard to undo). ASSUMPTION: no custom
  domain yet, so the header is set now and takes full effect when one is added.
- **COOP:** `Cross-Origin-Opener-Policy: same-origin`. Safe here because login
  is cookie sessions through our own functions with top-level redirects, not a
  popup that needs `window.opener` (ADR 0003). If a future flow uses a popup
  (for example a Google popup), revisit with Vera.
- **Function responses need their own headers** (rules above don't reach
  them). Every function sets `X-Content-Type-Options: nosniff` and
  `Cache-Control: no-store` on its responses (JSON and errors alike). Put it in
  one shared `json()` helper in `_lib`. `examples/netlify/functions/prices.mjs`
  shows it, and `invoke-locally.mjs` asserts it.
- **CSP `connect-src` stays `'self'`**, matching ADR 0003 (cookie sessions
  through our functions: the browser never calls Supabase).

## Supabase Auth and our headers (2026-12-13, ADR 0003)

- **CSP needs no Supabase entry.** The browser only calls `/api`. Supabase and
  Google are reached by top-level navigations (redirects), which `connect-src`
  doesn't govern. "Continue with Google" is a link to `/api/auth/google`, not
  a form, so `form-action 'self'` still holds.
- `img-src` is narrowed to `'self' data: https://images.openfoodfacts.org` (A17).
  We don't show Google profile photos.
- Header rules don't reach function responses, so every `/api/auth/*`
  function sets `Cache-Control: no-store` and its own cookies (`Set-Cookie`
  is ignored in header rules anyway).
- If the owner picks browser-held sessions instead (ADR 0003 option A), add
  `connect-src 'self' https://<project-ref>.supabase.co` and get Vera's sign-off.
