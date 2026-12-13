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
