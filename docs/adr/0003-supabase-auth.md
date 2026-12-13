# ADR 0003: Supabase Auth for login, roles and the token check in every function

- Status: **Accepted** for everything the owner decided in D7 (2026-12-13).
  Five parts use working defaults until the owner answers: token storage (Q20),
  who may run paid deal searches (Q21), what a plain `user` may see (Q22),
  MFA for Approve (Q23) and MFA on every `super_admin` route (Q24). See `../08-owner-decisions.md`.
- Date: 2026-12-13. Amended 2026-12-13 after the security review (Vera B1, S3,
  S4, S6 to S10, N11 to N17) and the QA review (Quinn).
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
- Sign-up returns a fake user instead of "already registered" only when
  Confirm email **and** Confirm phone are both on (`passwords-signup-reset.md`).

## Decision

### 1. Supabase is the one outside service
Supabase holds `auth.users` and `public.profiles` only. All app data stays in
Netlify Blobs (ADR 0001). The architecture rule "no other servers" gets one
named exception (recorded in `../08-owner-decisions.md`).

### 2. Keys
Netlify env vars `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Functions
scope; production and preview values differ, §10). **No Supabase secret key or
`service_role` key exists in Netlify, the repo, the front end or any prompt.**
In the Supabase project itself, the legacy `anon` and `service_role` keys are
disabled and any secret key is deleted (setup steps, `../05-architecture.md`).

The guard **refuses to start** (`readAuthEnv` in
`knowledge/supabase-auth-engineer/examples/function-guard.mjs`) if:
- `SUPABASE_PUBLISHABLE_KEY` doesn't start with `sb_publishable_`;
- any env var **name** matches `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`;
- any env var **value** starts with `sb_secret_`, or is a JWT whose payload
  has `role: "service_role"` (a legacy secret key pasted under an innocent name).

Functions call Supabase **as the signed-in user** (publishable key + the
user's JWT), so RLS always applies.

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

**Residual risk and mitigations (rewritten 2026-12-13, Vera S3):** any script
running on our origin, whether from an XSS or a bad approved front-end change
anywhere in `src/`, can call `/api` **as the signed-in owner while the page is
open**. HttpOnly cookies stop it taking the token away; they don't stop it
acting. So:
- **The Console front end can't be changed from the Console.** The Agents
  page, chat, diff view, Approve dialog and the authenticator-code prompt live
  under `src/console/**` with their own HTML entry, and both are on the deny
  list (`../06-agent-console-and-security.md` §4). The screen that shows the
  owner a diff and asks for a code is never code an agent wrote.
- **A script can't add its own authenticator.** `/api/auth/mfa/enroll`
  refuses when the account already has a verified factor (checked live with
  `getUser()`); TOTP enrollment is turned off in the Supabase dashboard right
  after the owner's setup; there is no unenroll route, so factors change only
  in the dashboard.
- **A script can't approve on its own.** Approve needs a TOTP code entered
  within 5 minutes, the proposal's one-time nonce and an `Origin` match (§8).
  The remaining gap: in the 5 minutes after the owner enters a code, a hostile
  script on the same origin could approve another **pending** proposal. The
  owner reads every diff before approving, and the Deploy Preview variant
  (doc 06 §3) adds a second look.
- Strict CSP (`script-src 'self'`, no inline script), all model and product
  text rendered with `textContent`, service-worker code denied to agents.
- Cookie theft from the device → 1-hour access token, refresh token reuse
  detection on, "Sign out everywhere" (`signOut({ scope: 'global' })`).

Cookies (all `Secure`, `HttpOnly`):
- `__Host-sb-access`: the access token, `Path=/`, `SameSite=Lax`, `Max-Age` = `expires_in`.
  Lax, not Strict, so the first page load after the Google redirect is signed in.
- `__Secure-sb-refresh`: the refresh token, `Path=/api/auth`, `SameSite=Strict`, `Max-Age` 30 days (ASSUMPTION).
- `__Secure-sb-pkce`: the PKCE code verifier, `Path=/api/auth`, `SameSite=Lax`, `Max-Age` 600 s.

If the owner prefers option A, the guard must be changed to accept
`Authorization: Bearer` on sync functions (today only background functions
accept it, §5); the CSP must then add `connect-src https://<project-ref>.supabase.co`,
and Vera must sign off on the localStorage risk in writing.

### 4. Routes (all Netlify Functions, all JSON unless noted, rate-limited)

| Route | Method | Does | Guard |
|---|---|---|---|
| `/api/auth/signup` | POST | `signUp` with `emailRedirectTo` = `/api/auth/confirm`; always answers "Check your email"; a metadata `role` is ignored | none (public), Origin check, 5/60 s, constant-time padding |
| `/api/auth/login` | POST | `signInWithPassword`, sets cookies; one generic error (also for an unconfirmed email) | none, Origin check, 5/60 s |
| `/api/auth/logout` | POST | `signOut({ scope: 'local' })` with the refresh token, clears cookies; `?everywhere=1` uses `global` | signed in |
| `/api/auth/forgot` | POST | `resetPasswordForEmail` (`redirectTo` = `/api/auth/confirm`); always the same answer | none, Origin check, 3/60 s, constant-time padding |
| `/api/auth/confirm` | GET | Checks `type` is `email` or `recovery` and `token_hash` has the expected shape, then returns a small no-script HTML page with a **Continue** button (a form that POSTs the same values). Does **not** use the token | none |
| `/api/auth/confirm` | POST | `verifyOtp({ token_hash, type })` for `email` and `recovery` only, sets cookies, 303 to an **allow-listed** relative `next` (`/`, `/reset-password`). Expired, used or bad hash → one generic error page | none (the token hash is the proof), Origin check |
| `/api/auth/reset` | POST | `updateUser({ password })` after a recovery sign-in | signed in; the newest sign-in (ignoring a TOTP step right after it) is the email-link method and under 10 minutes old, else 403 `reauth_required` (ASSUMPTION: the method is `otp`; Nora confirms `otp` or `recovery` on the preview project); if the account has a verified factor, also `aal2` |
| `/api/auth/google` | GET | `signInWithOAuth({ provider: 'google', options: { redirectTo: '/api/auth/callback', skipBrowserRedirect: true } })`, stores the verifier cookie, 302 to Supabase | none, 10/60 s |
| `/api/auth/callback` | GET | `exchangeCodeForSession(code)` with the verifier cookie, sets cookies, 302 to `/` | none (PKCE verifier is the proof) |
| `/api/auth/refresh` | POST | `refreshSession` with the refresh cookie, new cookies. Expired, revoked or reused refresh token → **401** and both cookies cleared | refresh cookie, Origin check |
| `/api/auth/mfa/enroll` | POST | Start TOTP enrollment; returns the QR/secret once. **409 if the account already has a verified factor** (live `getUser()` check) | signed in, Origin check, 5/60 s |
| `/api/auth/mfa/challenge`, `/api/auth/mfa/verify` | POST | Challenge and verify a TOTP code; new cookies at `aal2`. Wrong code → one generic error | signed in, Origin check, 5/60 s |
| `/api/me` | GET | `{ id, role, aal, mfaEnrolled }` for the caller only (decides which screens to show) | signed in |

There is no unenroll route: factors are removed only in the Supabase dashboard.

**GET never changes app state.** The access cookie is `SameSite=Lax`, so it
rides along on cross-site top-level GETs. Only `/api/auth/callback` signs the
browser in on a GET (the PKCE verifier cookie is the proof). Every other change,
including email confirmation, is a POST with an `Origin` check.

**Why the confirm page is a POST (decided 2026-12-13, Vera N14):** email
security scanners open links before people do and would use up the one-time
token; and a GET that signs in lets an attacker send the owner a link that
signs them into the attacker's account. Rejected: verify on the GET (one tap
less, but both problems stay). Trade-off accepted: one extra tap after
clicking the email link.

**Constant-time padding (Vera S8):** sign-up and forgot-password always take
at least the same fixed time (ASSUMPTION: 1.5 s, tuned on the preview project)
whether or not the email exists, so response time doesn't reveal accounts.

"Continue with Google" is a **link** to `/api/auth/google`, not a form, so
CSP `form-action 'self'` still holds. `next` and `redirectTo` are never taken
from the request except as one of the allow-listed relative paths (no open redirect).

### 5. The guard in every function
Before any work, each function (except the public auth routes above):
1. Reads the token from `__Host-sb-access`. **Only background functions**
   accept `Authorization: Bearer` (the token forwarded by the sync function,
   ADR 0002); a sync function ignores that header (Vera N13).
2. Verifies it with `jose` against the project JWKS: `algorithms: ['ES256']`,
   `issuer: ${SUPABASE_URL}/auth/v1`, `audience: 'authenticated'`, `sub` and
   `exp` required, 30 s clock tolerance. Bad token → **401**. JWKS can't be
   fetched (network error, 5xx, timeout) → **503** `auth_unavailable`, not 401,
   so an outage isn't mistaken for a sign-out (Vera N11).
3. Rejects anonymous users: a token with `is_anonymous: true` → **401**.
   Anonymous sign-ins stay off in the project (Vera N12).
4. Reads `role` from `profiles?id=eq.{sub}` with the user's token (RLS returns
   only their own row). No row or unknown role → **403**. Supabase down → **503** (fail closed).
5. Checks the route's required role → **403** `no_access`.
6. `super_admin` routes: `aal` must be `aal2` → else **403** `step_up_required`
   (Q24 working default, §8).
7. For Approve: step-up (§8) → **403** `step_up_required`.

Background functions get the user's access token forwarded by the sync
function that queued them, plus `x-internal-secret`, and run the same guard
(ADR 0002). There are no scheduled functions (D5: manual searches only), so
every function has a user to check. Proven in `knowledge/supabase-auth-engineer/examples/function-guard.test.mjs` (79 cases)
(request cases plus config checks, including expired, wrong issuer, wrong audience, another key, `alg: none` and HS256).

### 6. Roles and the `profiles` table
- `role` is `user` (default) or `super_admin` (check constraint). A sign-up
  trigger creates the row with the default role and **never reads metadata**.
- RLS: select own row only; no insert or delete for clients; update only of
  `display_name` (column privilege); a guard trigger refuses any role change
  unless both `session_user` and `current_user` are `postgres` or `supabase_admin` (so a security definer function called over the API can't change a role). Proven in `knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs`.
- `display_name` is user-written text (Vera N16): check constraints in the
  migration limit it to 80 characters and reject control characters (C0, DEL,
  C1) and bidi or direction marks (U+061C, U+200E, U+200F, U+2028, U+2029,
  U+202A to U+202E, U+2066 to U+2069); the UI renders it with `textContent` only.

**Granting `super_admin` (rewritten 2026-12-13, Vera B1).**

*The attack this stops:* registration is open and the owner's email address
is public. An attacker signs up **with the owner's address and the
attacker's own password**. Supabase emails the owner a confirm link; if the
owner clicks it, they confirm the **attacker's** password on that account.
Promoting "the confirmed account with my email" would then make the
attacker's login a `super_admin`.

*The procedure* (the exact steps are in `../05-architecture.md`, "Owner setup steps"):
1. Run the migration while **new sign-ups are still off**, so nobody can
   register first.
2. The owner creates their own account in the Supabase dashboard
   (Authentication → Users → Add user, ASSUMPTION: exact labels), with a
   **strong new password** and auto-confirm on. If the email already exists,
   the owner **deletes that user first**: they never made it.
3. Promote **by ID**, never by email:
   `update public.profiles set role = 'super_admin' where id = '<owner-user-id>';` (the CHECK, ONE ACCOUNT and DEMOTE statements are also in the migration file and are run from there)
   It must say 1 row changed. Then
   `select count(*) from auth.users where lower(email) = lower('<owner email>');`
   must return 1, and
   `select id, role from public.profiles where role = 'super_admin';`
   must list exactly one row, the owner's ID. (The same lines are in the
   migration's owner comment and run in `profiles-rls.test.mjs`.)
4. The owner signs in to the app **with their own password** (this proves the
   account is theirs), enrolls TOTP at once, then turns **TOTP enrollment off**
   in the dashboard (verification stays on).
5. If the owner instead signed up through the app: don't promote that
   account (an attacker may have pre-registered it and added their own TOTP
   factor, Vera S24). Delete it in Authentication → Users and create the
   owner's account in the dashboard as in step 1.

No app screen or API can grant the role. Demote the same way with `role = 'user'`.
- Demotion works at once: the guard reads `profiles` on every request (no role in the JWT).
  The custom-claims hook was rejected for that reason (`column-privileges-and-rbac.md`).

### 7. Who can do what

| Action | `user` | `super_admin` |
|---|---|---|
| Sign up, log in, log out, reset password, see "you don't have access" | yes | yes |
| Set up the authenticator app (first factor only) | yes | yes (then turned off in the dashboard) |
| Agents page, agent list, chat (`/api/agents*`) | **no (403)** | yes, at `aal2` (Q24) |
| Approve a proposal | **no (403)** | yes, at `aal2` with a TOTP code under 5 minutes old |
| Run a paid deal search (Claude + web search) | **no (403)** (Q21, recommended) | yes, at `aal2` (Q24) |
| Catalog, prices, history, alerts, settings (the owner's business data) | **no (403)** until the owner decides (Q22) | yes, at `aal2` (Q24) |

### 8. Step-up (Q23 and Q24, working defaults)
- **Every `super_admin` route** (Q24, ASSUMPTION: recommended default, pending
  the owner): the token must have `aal = aal2`. A `super_admin` at `aal1`
  gets 403 `step_up_required` and the UI asks for the authenticator code. The
  rule is "`super_admin` routes need `aal2`", with no per-request factor
  lookup; the setup order (§6) has the owner enroll TOTP right after
  promotion, so in practice it means "once TOTP is enrolled". A stolen or
  reused password alone then opens nothing. `/api/me` and `/api/auth/mfa/*`
  stay open at `aal1` so the owner can reach the code prompt.
- **Approve** (Q23): `aal = aal2`, a `totp` entry in `amr` no older than
  5 minutes, **and a live `getUser()` check** in the guard (so a session that
  was signed out fails at once, not when the token expires; Vera S6). All
  three are in the guard example's `stepUp` path.
- If the owner answers "no" to Q24, only Approve keeps the step-up and the
  other `super_admin` routes accept `aal1`.

Trade-off accepted: the owner types an authenticator code each time a new
session starts, not only when approving.

### 9. Email confirmation and open registration
- **Confirm email stays on**, and **Confirm phone is on too**: Supabase gives
  the fake-user answer to a sign-up for an existing email only when both are
  on. Sign-up and forgot-password always give the same answer and take the
  same time (§4), so nobody can test which emails have accounts. Login errors
  never say which part was wrong, including "email not confirmed".
- **Minimum password length** is set in the project (ASSUMPTION: 12
  characters; Nora confirms the setting and any extra rules).
- **Custom SMTP before open registration:** Supabase's default email service
  sends only about 2 emails an hour, which can't serve confirmations and
  resets for a public sign-up page. Custom SMTP is set up before sign-ups are
  turned on (setup steps).
- **Open registration risk:** anyone on the internet can create a `user`
  account (by email or Google). Controls: a `user` can reach nothing but the
  "no access" screen (§7), every function checks the role, sign-up is
  rate-limited, email must be confirmed, anonymous sign-ins are off, and no
  paid action is open to `user`. The owner checks the Supabase Users list now
  and then. New sign-ups stay off until the owner's own account is created and
  promoted (§6); turning them off again is the fallback if strangers become a nuisance.

### 10. Previews and production
- **Two Supabase projects:** production and preview. Deploy previews get the
  preview project's URL and publishable key, so code under review never
  touches production accounts. The production allow list has **no**
  `netlify.app` wildcards.
- Google: the production Google client lists only the production Supabase
  callback. A preview Google client is optional; previews can use email login only.
- **Netlify Blobs:** previews and branch deploys open only deploy-scoped stores
  through `_lib/blobs.ts` `openStore`, never the production stores (Vera B21; docs/05 Data storage).

### 11. Response headers from auth functions
Every `/api/auth/*` and `/api/me` response sets `Cache-Control: no-store` and
`X-Content-Type-Options: nosniff` (Netlify header rules don't apply to
function responses, Vera N17). The confirm interstitial (§4) also sets its own
`Content-Security-Policy: default-src 'none'; form-action 'self'; frame-ancestors 'none'`.

### 12. Owner setup (done once, in this order)
See `../05-architecture.md` "Owner setup steps": project, keys (legacy keys
disabled, no secret key), ES256 signing key, auth settings with sign-ups off,
URL Configuration, email templates, migration, the owner's account created in
the dashboard and promoted by ID, Netlify env vars, first sign-in and TOTP,
TOTP enrollment off, custom SMTP, Google, sign-ups on, revoke the legacy JWT
secret, preview project.

## Consequences
- The browser never holds a Supabase token. CSP stays `connect-src 'self'`.
- Each `/api` request costs one JWKS-cached signature check and one small
  Supabase read for the role (Approve adds a `getUser()`). If that gets slow,
  cache the role for 60 s per `sub` in memory (never in Blobs), with Vera's review.
- About 12 auth routes to build and test (QA plan in `../07-testing-and-accessibility.md`).
- `SESSION_SECRET`, `OWNER_PASSWORD_HASH` and the `sessions` store are gone.
- The owner needs the authenticator app for every `super_admin` session (Q24).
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
- **Promote "the confirmed account with my email"** (the first version of §6):
  open to the pre-registration attack above. Rejected for promote-by-ID after
  a dashboard-created account.
- **Per-request factor lookup to apply `aal2` only "once enrolled"** (§8):
  one more Supabase call on every request for the same result, given the setup order.
- **Unenroll route in the app:** a hostile script could remove the owner's
  factor; the dashboard is enough for a one-owner app.
