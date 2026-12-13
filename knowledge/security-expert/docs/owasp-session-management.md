# OWASP: Session Management Cheat Sheet (key points)

Source: https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html (fetched 2026-12)

- **Entropy:** session IDs need at least 64 bits of entropy from a CSPRNG.
  For a stored token (or the secret verifier in a split design) generate at
  least **128 bits; prefer 160 or more**.
- **Store a hash, not the token:** anyone who can read a store of raw tokens
  can reuse them. One approach is an identifier + secret verifier split: the
  cookie carries both, the server stores the identifier and the full SHA-256
  hash of the verifier, and on each request hashes the verifier and compares.
- **Cookie attributes:**
  - `Secure` (only over HTTPS). Set or regenerate the cookie after any
    redirect to HTTPS.
  - `HttpOnly` (scripts can't read it). Mandatory for session IDs.
  - `SameSite=Strict` excludes cross-site requests; `Lax` allows top-level
    cross-site navigations with safe methods.
  - The `__Host-` prefix requires `Secure`, no `Domain`, and `Path=/`.
    **Recommended for session IDs.** Example from the sheet:
    `Set-Cookie: __Host-SessionID=<value>; Secure; HttpOnly; SameSite=Strict; Path=/`
- **Never** put tokens, session IDs or JWTs in `localStorage` or
  `sessionStorage`: any script on the origin can read them, so one XSS leaks
  them.
- **Renew the session ID** after any privilege change, above all at login, to
  stop session fixation.
- **Timeouts:** set both idle and absolute timeouts. Common idle timeouts:
  2–5 minutes for high-value apps, 15–30 minutes for low-risk apps. NIST SP
  800-63B-4 bounds: AAL2 reauthenticate within 24 hours, idle at most 1 hour.

## For Snack Deal Finder

Since ADR 0003 (`docs/adr/0003-supabase-auth.md` §3) **Supabase issues the
sessions**; we do not mint or store our own session IDs, and there is no
`sessions` store in Blobs. Netlify Functions hold the Supabase session in
cookies, so page scripts never see a token. Netlify ignores `Set-Cookie` in
`_headers`, so the auth functions set the cookies in their responses.

| Cookie | Holds | Attributes |
|---|---|---|
| `__Host-sb-access` | access token (JWT, 1 hour) | `Secure; HttpOnly; SameSite=Lax; Path=/`, `Max-Age` = `expires_in` |
| `__Secure-sb-refresh` | refresh token (single-use, reuse detection on) | `Secure; HttpOnly; SameSite=Strict; Path=/api/auth`, 30 days (`ASSUMPTION:`) |
| `__Secure-sb-pkce` | PKCE code verifier during Google login | `Secure; HttpOnly; SameSite=Lax; Path=/api/auth`, 600 s |

- The access cookie is `Lax`, not `Strict`, so the first page load after the
  Google redirect is signed in. That makes it ride along on cross-site
  top-level GETs, so **GET never changes state** and every state-changing
  request has an Origin / Fetch Metadata check (`owasp-csrf.md`).
- The refresh cookie is limited to `/api/auth` and is `Strict`: it is sent
  only to the refresh and logout routes.
- Tokens never go in `localStorage`, `sessionStorage`, URLs or logs.
- Supabase renews the refresh token on every refresh (fixation) and detects
  reuse. "Sign out everywhere" uses `signOut({ scope: 'global' })`.
- Timeouts: the access token lasts 1 hour and can't be revoked before `exp`,
  so the guard reads `profiles.role` on every request (demotion is immediate)
  and Approve needs a live `getUser()` plus MFA within 5 minutes.
- `examples/session-token.mjs` (own id + verifier sessions, hashed in Blobs)
  is kept only to show the OWASP pattern. It is not used by the app.
