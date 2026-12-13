---
name: netlify-functions
description: "Writing Netlify Functions for Snack Deal Finder: v2 handler, config (path, method, rateLimit), sync, streaming, background and scheduled limits, environment variables and waitUntil. Use when writing, configuring or reviewing a function."
user-invocable: false
---

# Netlify Functions

- **File:** `netlify/functions/<name>.mts`, `export default async (req: Request, context: Context) => Response` and `export const config: Config = { path: "/api/...", method: [...], rateLimit: {...} }`.
- **Limits:** sync 60 s; streaming 60 s and up to 20 MB; buffered request/response 6 MB; memory 1024 MB by default.
- **Background:** set `config.background: true` (preferred), or the older `-background` filename suffix. Returns **202** at once, runs up to **15 min**, payload up to 256 KB, and retries after +1 and +2 minutes on error, so make it **idempotent** (job ID in Blobs). Results go to Blobs, and the client polls.
- **Scheduled:** `config.schedule` cron in **UTC**. Runs up to 30 s, only on the published deploy, with no payload. **Not used now** (D5: manual searches only); a scheduled function has no user token, so adding one needs a security review.
- **Background calls:** the sync function forwards the user's access token and sends `x-internal-secret: INTERNAL_JOB_SECRET`; the background function checks both (ADR 0002). The URL comes from the `APP_ORIGIN` env var, **never from the `Host` or `X-Forwarded-Host` header**; refuse to call if it is not set. Only background functions accept `Authorization: Bearer`; every sync function reads the token from the cookie and ignores that header (ADR 0003 §5).
- **Response headers:** `_headers` and `[[headers]]` don't apply to functions. Every function response (errors too) sets `X-Content-Type-Options: nosniff` and `Cache-Control: no-store`, and `Cross-Origin-Opener-Policy: same-origin`, in one shared helper.
- **Rate limit in code:** `rateLimit: { windowSize: 60, windowLimit: N, aggregateBy: ["ip", "domain"], action: "rate_limit" }`.
- **Env vars:** `Netlify.env.get()` or `process.env`. Must have the **Functions** scope. Read **at deploy time** (redeploy after changing). Variables in `netlify.toml` are **not** seen by functions.
- `context.waitUntil(promise)` for logging and usage writes after the response.
- **Every `/api/*` function runs the Supabase guard first** (except the public `/api/auth/*` entry routes): verify the JWT, read the role from `profiles`, 401/403 (`supabase-auth` skill). Then validate input, then act. Return JSON errors with no stack traces, and set `Cache-Control: no-store` on auth responses.

Details: `docs/05-architecture.md`, `docs/00-official-docs-digest.md`.
