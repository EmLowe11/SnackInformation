# ADR 0003: Supabase Auth for login, roles and the token check in every function

- Status: **Accepted** for everything the owner decided in D7 (2026-12-13).
  Four parts use working defaults until the owner answers: token storage (Q20),
  who may run paid deal searches (Q21), what a plain `user` may see (Q22), and
  MFA for Approve (Q23). See `../08-owner-decisions.md`.
- Date: 2026-12-13
- Deciders: software-architect (Iris), supabase-auth-engineer (Nora), reviewed by security-expert (Vera)
- Supersedes: the single-owner password login (D4) and the `sessions` Blobs store (ADR 0001)

## Context

The owner wants people to register and log in with email and password (sign
up, log in, log out, forgot password) and with **Continue with Google**, a
`profiles` table with a `role` (default `user`), RLS so people read only their
own row and can never change their role, and **only `super_admin`** on the
Agents page, chat and Approve. Every Netlify Function must check the Supabase
access token and the role on every request. Only the project URL and the
publishable key may be used, never the secret key (D7).

Facts this design rests on (notes with source links in
`knowledge/supabase-auth-engineer/docs/`):
- The publishable key is safe to expose and reaches only what RLS allows. A
  secret key bypasses RLS (`api-keys.md`).
- Access tokens are JWTs, 1 hour by default, and can't be revoked before
  `exp`. Refresh tokens never expire but are single-use, with reuse detection
  (`sessions-and-token-storage.md`).
- Browser supabase-js stores the session in `localStorage` by default.
  HttpOnly cookies work when the server owns the session (`sessions-and-token-storage.md`).
- ES256 signing keys are published at `/auth/v1/.well-known/jwks.json`.
  `getClaims()` checks signature and `exp` but not `iss` or `aud`
  (`jwts-signing-keys-getclaims.md`).
- `raw_user_meta_data` is user-editable. Security definer functions in exposed
  schemas are callable over the API (`row-level-security.md`).

## Decision

### 1. Supabase is the one outside service
Supabase holds `auth.users` and `public.profiles` only. All app data stays in
Netlify Blobs (ADR 0001). The architecture rule "no other servers" gets one
named exception (recorded in `../08-owner-decisions.md`).

### 2. Keys
Netlify env vars `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Functions
scope; production and preview values differ, §10). **No Supabase secret key or
`service_role` key exists in Netlify, the repo, the front end or any prompt.**
The guard refuses to start if one is configured
(`knowledge/supabase-auth-engineer/examples/function-guard.mjs`, `readAuthEnv`). Functions call Supabase
**as the signed-in user** (publishable key + the user's JWT), so RLS always applies.

### 3. Token storage (Q20, working default: option B)

| Option | How | For | Against |
|---|---|---|---|
| A. supabase-js in the browser (default `localStorage`) | Official default; implicit or PKCE in the browser | Least code; Supabase's main path | Any script on the page can read the **refresh token**, which never expires. Agents propose front-end JS through the Console, so one bad approved change could steal a `super_admin` session for good. CSP must open `connect-src` to Supabase. Breaks Vera's rule "no tokens in localStorage" |
| **B. Functions own the session in HttpOnly cookies (chosen)** | supabase-js runs **inside Netlify Functions**, PKCE flow, custom `storage`; tokens set as HttpOnly cookies | Browser JS never sees a token; CSP stays `connect-src 'self'`; fits the existing `/api` + cookie design and Vera's rule; tested (`knowledge/supabase-auth-engineer/examples/client-key-check.mjs`) | About 10 small auth routes to build; CSRF controls needed (planned anyway); Supabase calls the cookie route "limited support", so we follow its documented custom-`storage` hook and test it |
| C. In-memory or `sessionStorage` in the browser | supabase-js with a non-persistent store | Shorter exposure | Still readable by page scripts; the owner signs in again on every app open, which is bad in a store aisle |

**Why B:** the most valuable thing an attacker can steal is a `super_admin`
refresh token. Under B, an XSS or a bad approved front-end change can act
only while the page is open and can't take the token away. The cost is code
we would write anyway, because every call already goes through `/api`.

**Residual risk and mitigations:** an XSS can still call `/api` as the user
while the page is open → strict CSP (`script-src 'self'`, no inline script),
render all model and product text with `textContent`, Origin check on every
state-changing request, MFA step-up for Approve (§8), and the owner reads
every diff. Cookie theft from the device → 1-hour access token, refresh
token reuse detection on, "Sign out everywhere" (`signOut({ scope: 'global' })`).

Cookies (all `Secure`, `HttpOnly`):
- `__Host-sb-access`: the access token, `Path=/`, `SameSite=Lax`, `Max-Age` = `expires_in`.
  Lax, not Strict, so the first page load after the Google redirect is signed in.
- `__Secure-sb-refresh`: the refresh token, `Path=/api/auth`, `SameSite=Strict`, `Max-Age` 30 days (ASSUMPTION).
- `__Secure-sb-pkce`: the PKCE code verifier, `Path=/api/auth`, `SameSite=Lax`, `Max-Age` 600 s.

If the owner prefers option A, the guard already accepts `Authorization:
Bearer`; the CSP must then add `connect-src https://<project-ref>.supabase.co`,
and Vera must sign off on the localStorage risk in writing.

### 4. Routes (all Netlify Functions, all JSON, rate-limited)

| Route | Method | Does | Guard |
|---|---|---|---|
| `/api/auth/signup` | POST | `signUp` with `emailRedirectTo` = `/api/auth/confirm`; always answers "Check your email" | none (public), Origin check, 5/60 s |
| `/api/auth/login` | POST | `signInWithPassword`, sets cookies | none, Origin check, 5/60 s |
| `/api/auth/logout` | POST | `signOut({ scope: 'local' })` with the refresh token, clears cookies; `?everywhere=1` uses `global` | signed in |
| `/api/auth/forgot` | POST | `resetPasswordForEmail` (`redirectTo` = `/api/auth/confirm`); always the same answer | none, Origin check, 3/60 s |
| `/api/auth/confirm` | GET | `verifyOtp({ token_hash, type })` for `email` and `recovery`, sets cookies, redirects to an **allow-listed** relative `next` (`/`, `/reset-password`) | none (the token hash is the proof) |
| `/api/auth/reset` | POST | `updateUser({ password })` after a recovery sign-in | signed in, and the newest `amr` entry is under 10 minutes old (the recovery link just signed them in) |
| `/api/auth/google` | GET | `signInWithOAuth({ provider: 'google', options: { redirectTo: '/api/auth/callback', skipBrowserRedirect: true } })`, stores the verifier cookie, 302 to Supabase | none, 10/60 s |
| `/api/auth/callback` | GET | `exchangeCodeForSession(code)` with the verifier cookie, sets cookies, 302 to `/` | none (PKCE verifier is the proof) |
| `/api/auth/refresh` | POST | `refreshSession` with the refresh cookie, new cookies | refresh cookie |
| `/api/auth/mfa/*` | POST | enroll, challenge, verify TOTP (Q23) | signed in |
| `/api/me` | GET | `{ id, role, aal }` for the UI (decides which screens to show) | signed in |

**GET never changes app state.** The access cookie is `SameSite=Lax`, so it
rides along on cross-site top-level GETs; only `/api/auth/confirm` and
`/api/auth/callback` act on a GET, and they only sign the browser in (the
token hash or PKCE verifier is the proof). Every other change is a POST with
an `Origin` check.

"Continue with Google" is a **link** to `/api/auth/google`, not a form, so
CSP `form-action 'self'` still holds. `next` and `redirectTo` are never taken
from the request except as one of the allow-listed relative paths (no open redirect).

### 5. The guard in every function
Before any work, each function (except the public auth routes above):
1. Reads the token from `__Host-sb-access` (or `Authorization: Bearer`).
2. Verifies it with `jose` against the project JWKS: `algorithms: ['ES256']`,
   `issuer: ${SUPABASE_URL}/auth/v1`, `audience: 'authenticated'`, `sub` and
   `exp` required, 30 s clock tolerance. Fail → **401**.
3. Reads `role` from `profiles?id=eq.{sub}` with the user's token (RLS returns
   only their own row). No row or unknown role → **403**. Supabase down → **503** (fail closed).
4. Checks the route's required role → **403** `no_access`.
5. For Approve: step-up (§8) → **403** `step_up_required`.

Background functions get the user's access token forwarded by the sync
function that queued them, plus `x-internal-secret`, and run the same guard
(ADR 0002). There are no scheduled functions (D5: manual searches only), so
every function has a user to check. Proven in `knowledge/supabase-auth-engineer/examples/function-guard.mjs`
(19 request cases plus config checks, including expired, wrong issuer, wrong audience, another key, `alg: none` and HS256).

### 6. Roles and the `profiles` table
- `role` is `user` (default) or `super_admin` (check constraint). A sign-up
  trigger creates the row with the default role and **never reads metadata**.
- RLS: select own row only; no insert or delete for clients; update only of
  `display_name` (column privilege); a guard trigger refuses any role change
  unless `current_user` is `postgres`. Proven in `knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs` (12 tests).
- **`super_admin` is granted only by the owner**, in the Supabase SQL editor:
  `update public.profiles set role = 'super_admin' where id = (select id from auth.users where email = '<owner email>' and email_confirmed_at is not null);`
  Only a **confirmed** account can be promoted (someone could start a sign-up
  with the owner's address but can't confirm it); the owner checks that one row
  changed and that the ID matches the one on the app's account screen. No app
  screen or API can grant it. Demote the same way with `role = 'user'`.
- Demotion works at once: the guard reads `profiles` on every request (no role in the JWT).
  The custom-claims hook was rejected for that reason (`column-privileges-and-rbac.md`).

### 7. Who can do what

| Action | `user` | `super_admin` |
|---|---|---|
| Sign up, log in, log out, reset password, see "you don't have access" | yes | yes |
| Agents page, agent list, chat (`/api/agents*`) | **no (403)** | yes |
| Approve a proposal | **no (403)** | yes, with step-up |
| Run a paid deal search (Claude + web search) | **no (403)** (Q21, recommended) | yes |
| Catalog, prices, history, alerts, settings (the owner's business data) | **no (403)** until the owner decides (Q22) | yes |

### 8. Step-up for Approve (Q23, working default: MFA required)
The `super_admin` enrolls a TOTP factor. Approve needs `aal = aal2` and a
`totp` entry in `amr` no older than 5 minutes, plus a live `getUser()` call
(so a signed-out session fails at once rather than when the token expires).
Until MFA is enrolled, Approve answers `step_up_required`, and the UI leads
the owner to set it up.

### 9. Email confirmation and open registration
- **Confirm email stays on.** Sign-up and forgot-password always give the
  same answer, so nobody can test which emails have accounts. Login errors
  never say which part was wrong.
- **Open registration risk:** anyone on the internet can create a `user`
  account (by email or Google). Controls: a `user` can reach nothing but the
  "no access" screen (§7), every function checks the role, sign-up is
  rate-limited, email must be confirmed, and no paid action is open to `user`.
  The owner checks the Supabase Users list now and then. If strangers become a
  nuisance, Nora looks up the Supabase setting that stops new sign-ups and
  documents it with its source before anyone relies on it (Q22).

### 10. Previews and production
- **Two Supabase projects:** production and preview. Deploy previews get the
  preview project's URL and publishable key, so code under review never
  touches production accounts. The production allow list has **no**
  `netlify.app` wildcards.
- Google: the production Google client lists only the production Supabase
  callback. A preview Google client is optional; previews can use email login only.

### 11. Owner setup (done once, in this order)
See `../05-architecture.md` "Owner setup steps": Supabase project and ES256
signing key, URL Configuration, email templates, Google client, migration,
first sign-up, granting `super_admin`, MFA, Netlify env vars.

## Consequences
- The browser never holds a Supabase token. CSP stays `connect-src 'self'`.
- Each `/api` request costs one JWKS-cached signature check and one small
  Supabase read for the role. If that gets slow, cache the role for 60 s per
  `sub` in memory (never in Blobs), with Vera's review.
- About 10 auth routes to build and test (QA plan in `../07-testing-and-accessibility.md`).
- `SESSION_SECRET`, `OWNER_PASSWORD_HASH` and the `sessions` store are gone.
- `ASSUMPTION:` the access token `aud` is `authenticated`. Confirm on the
  real project before launch (`jwts-signing-keys-getclaims.md`).

## Options rejected
- **Single-owner password** (D4): superseded by the owner's request.
- **Netlify Identity:** the owner chose Supabase.
- **Browser-held sessions (option A or C):** see §3. Option A is the fallback if the owner insists.
- **Role in the JWT through a custom access token hook:** stale until the
  next refresh; adds a hook to maintain.
- **Using the secret key in functions to read roles:** forbidden by D7, and
  it bypasses RLS, so a bug in our code would expose every profile.
