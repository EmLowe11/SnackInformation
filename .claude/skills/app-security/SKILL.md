---
name: app-security
description: "Application security for Snack Deal Finder: login and sessions, CSRF, CSP and headers, secrets handling, environment variables, input validation and safe rendering. Use when building or reviewing anything that touches auth, secrets, input or output."
user-invocable: false
---

# App security

- **Login on every `/api/*` function,** checked on the server (never only hidden in the UI). Owner-only, invite-only accounts. Working default: single-owner password (scrypt hash) until the owner decides (`docs/08-owner-decisions.md` D4).
- **Sessions:** random ID in a cookie with `HttpOnly; Secure; SameSite=Strict; Path=/`, stored hashed in Blobs `sessions` with expiry; rotate on login; sign out everywhere.
- **CSRF:** SameSite=Strict, plus checking the `Origin` header on every state-changing request.
- **Step-up auth** for Approve (re-enter the password, or a fresh login within 5 minutes).
- **Secrets** only in Netlify env vars with the Functions scope. Never in the repo, the browser bundle, logs, error messages or model prompts.
- **Headers:** a strict CSP (`script-src 'self'`, `connect-src 'self'`, `frame-ancestors 'none'`), `nosniff`, a referrer policy and a permissions policy.
- **Input:** validate every request against a schema (`structured-data-validation`). **Output:** render model and external text as text only.
- **Logging:** log events and counts, not secrets, cookies or full prompts.
- Dependencies: keep few, pin them, and review changes (`package.json` is on the Console deny list).

Details: `docs/06-agent-console-and-security.md`.
