---
name: app-security
description: "Application security for Snack Deal Finder: Supabase Auth tokens and roles checked in every function, HttpOnly cookie sessions, CSRF, CSP and headers, secrets handling (publishable key only, no Supabase secret key), environment variables, open registration, input validation and safe rendering. Use when building or reviewing anything that touches auth, secrets, input or output."
user-invocable: false
---

# App security

- **Login is Supabase Auth** (D7, `docs/adr/0003-supabase-auth.md`). Every `/api/*` function (except the public `/api/auth/*` entry routes) verifies the access token (JWKS, ES256 only, issuer, audience `authenticated`, `exp`, `sub`) and then reads `profiles.role` **with the user's own token** under RLS. 401 not signed in, 403 wrong role, 503 fail closed. Never only hidden in the UI.
- **Roles:** `user` (default, anyone can register) and `super_admin` (granted only by the owner in the SQL editor). Agents page, chat, Approve, paid searches and, until the owner decides, business data: `super_admin` only. Never authorize on `user_metadata` or on a role claim in the JWT.
- **Keys:** only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`. **No Supabase secret or `service_role` key anywhere.** The guard refuses to start if it sees one: it checks **values** (`sb_secret_` keys and JWTs whose `role` is `service_role`) and **names** (`/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`) in the environment.
- **Token check details:** if the JWKS can't be fetched, answer **503** (fail closed), never accept an unverified token. Anonymous users (anonymous sign-ins) are rejected: the token must be a real signed-in user. `Authorization: Bearer` is accepted only in background functions (forwarded by the function that queued them); browser requests use the cookie. Every `super_admin` route requires `aal2` (authenticator code), else 403 `step_up_required`; `/api/me` and `/api/auth/mfa/*` stay open at `aal1` (`ASSUMPTION:` pending owner, Q24).
- **Sessions:** tokens live only in cookies set by functions: `__Host-sb-access` (HttpOnly, Secure, SameSite=Lax, Path=/, 1 hour) and `__Secure-sb-refresh` (HttpOnly, Secure, SameSite=Strict, Path=/api/auth). No tokens in `localStorage`, URLs, logs or prompts. Refresh-token reuse detection on. Log out = `signOut({ scope: 'local' })` plus clearing cookies; offer "Sign out everywhere".
- **CSRF:** `Origin` check (or `Sec-Fetch-Site: same-origin`) on every state-changing request, plus SameSite cookies; per-proposal nonce for Approve. **GET never changes app state** (the access cookie is Lax); only `/api/auth/callback` signs in on a GET (the PKCE verifier cookie is the proof). Email confirm is a Continue page whose button POSTs; queued deal searches start from a POST.
- **Step-up for Approve (Q23):** `aal2`, a `totp` entry in `amr` under 5 minutes old, and a live `getUser()` check.
- **Open registration:** sign-up, login and forgot password are rate-limited, always give enumeration-safe answers, and Confirm email stays on. A new account can reach nothing paid or private.
- **Redirects:** exact URLs in the production Supabase allow list; our `next` parameter is one of a fixed list of relative paths.
- **Secrets** only in Netlify env vars with the Functions scope, production context only for the Claude key, GitHub token and internal secret. Never in the repo, the browser bundle, logs, error messages or model prompts.
- **Headers:** a strict CSP (`script-src 'self'`, `connect-src 'self'` (the browser never calls Supabase directly), `img-src 'self' data: https://images.openfoodfacts.org`, `form-action 'self'`, `frame-ancestors 'none'`), `nosniff`, a referrer policy and a permissions policy. Functions set `Cache-Control: no-store` on auth responses.
- **Input:** validate every request against a schema (`structured-data-validation`). **Output:** render model and external text as text only.
- **Logging:** log events and counts, not tokens, cookies, emails or full prompts.
- Dependencies: keep few, pin them, and review changes (`package.json` is on the Console deny list).

Details: `docs/06-agent-console-and-security.md`, `docs/adr/0003-supabase-auth.md`.
