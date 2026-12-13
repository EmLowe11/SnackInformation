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
`Strict-Transport-Security`, `X-Content-Type-Options: nosniff`,
`Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (camera on for barcode scan only if the owner wants it),
`X-Frame-Options: DENY`. `sw.js` gets `Cache-Control: no-cache` so updates
reach phones.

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
