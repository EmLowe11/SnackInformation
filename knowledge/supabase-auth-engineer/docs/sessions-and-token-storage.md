# Sessions and where tokens live

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/auth/sessions
- https://supabase.com/docs/reference/javascript/initializing
- https://supabase.com/docs/reference/javascript/auth-signout

## Sessions
- A session = a short-lived **access token (JWT)** + a **refresh token**
  (never expires, single use). Default JWT expiry 1 hour is recommended; above
  1 hour is discouraged; under 5 minutes causes clock-skew trouble.
- `supabase-js` refreshes automatically (`autoRefreshToken` defaults to true);
  listen for `TOKEN_REFRESHED` with `onAuthStateChange`.
- By default a session lasts until sign-out. Time-box, inactivity timeout and
  single-session-per-user exist on **Pro plans and up**; they are enforced at
  the next refresh, so the real limit is the setting plus the JWT expiry.
- **Refresh token reuse detection**: reuse outside a 10-second window (and not the
  parent-token case) revokes the whole session. It guards against leaked refresh
  tokens (logs, URLs), **not** against a session stolen from the device.
- Each access token has a `session_id` claim (row in `auth.sessions`). After
  sign-out that row is deleted, so a server can check it for the most sensitive
  actions. Rows can outlive time-box or inactivity expiry, so a row alone doesn't prove the session is valid.

## Storage
- Browser `createClient(url, publishableKey)` with `persistSession` saves the
  session in **localStorage** by default. Any script on the page can read it.
- **HTTP-only cookies**: Supabase says this works for the server-rendered pattern.
  Override `auth.storage` (`getItem`, `setItem`, `removeItem`, async allowed)
  **on the server** to read and write cookies. If the browser JS needs the
  tokens itself, HTTP-only cookies don't work. Cookies should have a far-future `Expires`/`Max-Age` and let Supabase control validity.
- Our decision (ADR 0003): the **Netlify Functions hold the session in
  HttpOnly cookies**. The browser never sees the access or refresh token, and
  every function reads the token from the cookie and verifies it.

## Sign-out reminder
`signOut()` defaults to **global** (all devices). The access token keeps
working until it expires, whatever the scope. Our guard closes that gap for
**Approve** and **Set new password**: they ask `GET /auth/v1/user`, which fails
once the session is signed out (`jwts-signing-keys-getclaims.md`). Elsewhere
a signed-out token works until `exp` (at most 1 hour); for `super_admin`
routes it must also be `aal2`.
