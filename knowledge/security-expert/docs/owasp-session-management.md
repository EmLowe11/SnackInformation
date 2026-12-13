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

One owner login. `__Host-sdf_session` cookie, `Secure; HttpOnly;
SameSite=Strict; Path=/`. Store only the SHA-256 of the verifier in Netlify
Blobs (strong consistency). Idle 1 hour, absolute 24 hours (`ASSUMPTION:`
until the owner decides). Netlify ignores `Set-Cookie` in `_headers`, so
cookies are set by the login function's response.
