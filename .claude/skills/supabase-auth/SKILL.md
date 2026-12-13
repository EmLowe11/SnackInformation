---
name: supabase-auth
description: "Supabase Auth for Snack Deal Finder: email and password sign up, log in, log out and reset, Continue with Google, PKCE through Netlify Functions, HttpOnly cookie sessions, verifying access tokens in every function, publishable key only, redirect allow list and MFA step-up. Use when building, configuring, testing or reviewing login, sessions or the function auth guard."
user-invocable: false
---

# Supabase Auth

- **Keys:** only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (Netlify env vars, Functions scope). **No secret key and no `service_role` key anywhere** (owner decision D7). Placeholder in docs and tests: `sb_publishable_EXAMPLE`.
- **Flow:** PKCE, run by Netlify Functions under `/api/auth/*` (sign-up, login, logout, forgot, reset, Google start, callback, confirm, refresh, MFA verify). The browser never holds Supabase tokens: access token in `__Host-sb-access` (HttpOnly, Secure, SameSite=Lax, Path=/), refresh token in `__Secure-sb-refresh` (Path=/api/auth, SameSite=Strict). ADR 0003.
- **Every function** runs the guard first: verify the JWT with `jose` against `${SUPABASE_URL}/auth/v1/.well-known/jwks.json`, `algorithms: ['ES256']`, `issuer: ${SUPABASE_URL}/auth/v1`, `audience: 'authenticated'`, `sub` required. Then read `profiles.role` **with the user's own token** (RLS). 401 not signed in, 403 wrong role, 503 if Supabase is down (fail closed). `getClaims()` skips `iss` and `aud` checks, and `getSession()` is unsafe on a server.
- **Roles:** `user` (default) and `super_admin`. Agents page, chat, Approve and paid deal searches: `super_admin` only. Business data routes: `super_admin` until the owner decides otherwise (Q22).
- **Approve step-up:** `aal = aal2` and a `totp` entry in `amr` no older than 5 minutes, plus a live `getUser()` check.
- **Sign up:** Confirm email on. Always answer "Check your email" (no account enumeration). Never read a role from sign-up metadata.
- **Log out:** `signOut({ scope: 'local' })` for "this device"; the default is global. Clear both cookies. The access token lives until `exp` (keep 1 hour).
- **Google:** Google's redirect URI = the Supabase callback only (exact, no wildcards). Our `redirectTo` must be on the Supabase allow list; exact paths in production.
- **CSP stays `connect-src 'self'`**: the browser only calls `/api`. Google and Supabase are reached by top-level redirects.

Details: `docs/adr/0003-supabase-auth.md`, `knowledge/supabase-auth-engineer/`.
