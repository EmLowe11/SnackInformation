---
name: supabase-auth
description: "Supabase Auth for Snack Deal Finder: email and password sign up, log in, log out and reset, Continue with Google, PKCE through Netlify Functions, HttpOnly cookie sessions, verifying access tokens in every function, publishable key only, redirect allow list and MFA step-up. Use when building, configuring, testing or reviewing login, sessions or the function auth guard."
user-invocable: false
---

# Supabase Auth

- **Keys:** only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Netlify env vars, Functions scope). **No secret key and no `service_role` key anywhere** (owner decision D7). Placeholder in docs and tests: `sb_publishable_EXAMPLE`. `readAuthEnv` runs at module load and **refuses to start** if any env value starts `sb_secret_`, any `eyJ...` value has payload `role` `service_role`, or any name matches `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`.
- **Flow:** PKCE, run by Netlify Functions under `/api/auth/*` (sign-up, login, logout, forgot, reset, Google start, callback, confirm, refresh, MFA verify). The browser never holds Supabase tokens: access token in `__Host-sb-access` (HttpOnly, Secure, SameSite=Lax, Path=/), refresh token in `__Secure-sb-refresh` (HttpOnly, Secure, SameSite=Strict, Path=/api/auth). ADR 0003.
- **Token source:** the access cookie only. `Authorization: Bearer` only in functions that opt in (`source: 'bearer'`: background functions called by our sync function), and then only the header.
- **Every function** runs the guard first: verify the JWT with `jose` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, `algorithms: ['ES256']`, `issuer: ${SUPABASE_URL}/auth/v1`, `audience: 'authenticated'`, `requiredClaims: ['sub','exp']`, UUID `sub`, `role` claim `authenticated`, and refuse `is_anonymous === true`. Then read `profiles.role` **with the user's own token** (`Authorization: Bearer <user token>`, RLS) and `AbortSignal.timeout(5000)`. Never read a role from the JWT or `user_metadata` / `app_metadata`.
- **Status codes:** 401 only for jose token errors, a 401 from the role read, or a signed-out session on the live check; 403 wrong role or MFA needed; **503 for everything else** (JWKS outage or timeout, Supabase 5xx, odd answers). `getClaims()` skips `iss` and `aud` checks, and `getSession()` is unsafe on a server.
- **Roles:** `user` (default) and `super_admin`. Agents page, chat, Approve and paid deal searches: `super_admin` only. Business data routes: `super_admin` until the owner decides otherwise (Q22).
- **super_admin routes** need an `aal2` session (Q24 working default, ADR 0003 §8; no per-request factor lookup) → else 403 `step_up_required`. Routes open to any signed-in user (`/api/me`, `/api/auth/mfa/*`) work at `aal1`.
- **Approve step-up:** `aal2`, an integer `totp` timestamp in `amr` no older than 5 minutes and not in the future (30 s tolerance), and a live `GET ${SUPABASE_URL}/auth/v1/user` (apikey + the user's Bearer token): 401/403 → 401, other errors → 503, the `id` must equal `sub`.
- **Set new password** (`/api/auth/reset`): the newest sign-in method (ignoring a TOTP right after it) is `otp` and under 10 minutes old, plus `aal2` if the user has a verified factor (from the same live `/auth/v1/user` call) → else 403 `reauth_required`. `/api/auth/confirm` accepts only `type` `email` or `recovery` and lands on a fixed page per type; `next` from the request is ignored.
- **Sign up and forgot password:** Confirm email **and** Confirm phone on (only then Supabase hides existing accounts). Always answer "Check your email", padded to a fixed minimum time. Custom SMTP before registration opens (the built-in sender allows 2 emails an hour). Minimum password length 12 in our routes and the dashboard. Never read a role from sign-up metadata.
- **Rate limits:** Supabase sees Netlify's IPs, not the user's (ASSUMPTION), so our per-IP `config.rateLimit` on each auth route is the real limit.
- **Log out:** `signOut({ scope: 'local' })` for "this device"; the default is global. Clear both cookies. The access token lives until `exp` (keep 1 hour); Approve and Set new password refuse a signed-out session at once (live check).
- **Google:** Google's redirect URI = the Supabase callback only (exact, no wildcards). Our `redirectTo` must be on the Supabase allow list; exact paths in production.
- **CSP stays `connect-src 'self'`**: the browser only calls `/api`. Google and Supabase are reached by top-level redirects.
- **Tests:** `knowledge/supabase-auth-engineer/examples/function-guard.test.mjs` (79 cases) and `client-key-check.mjs`. A guard change isn't done until a test fails without it.

Details: `docs/adr/0003-supabase-auth.md`, `knowledge/supabase-auth-engineer/docs/` (`jwts-signing-keys-getclaims.md`, `mfa.md`, `passwords-signup-reset.md`).
