---
name: netlify-functions
description: "Writing Netlify Functions for Snack Deal Finder: v2 handler, config (path, method, rateLimit), sync, streaming, background and scheduled limits, environment variables and waitUntil. Use when writing, configuring or reviewing a function."
user-invocable: false
---

# Netlify Functions

- **File:** `netlify/functions/<name>.mts`, `export default async (req: Request, context: Context) => Response` and `export const config: Config = { path: "/api/...", method: [...], rateLimit: {...} }`.
- **Limits:** sync 60 s; streaming 60 s and up to 20 MB; buffered request/response 6 MB; memory 1024 MB by default.
- **Background:** set `config.background: true` (preferred), or the older `-background` filename suffix. Returns **202** at once, runs up to **15 min**, payload up to 256 KB, and retries after +1 and +2 minutes on error, so make it **idempotent** (job ID in Blobs). Results go to Blobs, and the client polls.
- **Scheduled:** `config.schedule` cron in **UTC**. Runs up to 30 s, only on the published deploy, with no payload. It only enqueues background work, sending `x-internal-secret: INTERNAL_JOB_SECRET`.
- **Rate limit in code:** `rateLimit: { windowSize: 60, windowLimit: N, aggregateBy: ["ip", "domain"], action: "rate_limit" }`.
- **Env vars:** `Netlify.env.get()` or `process.env`. Must have the **Functions** scope. Read **at deploy time** (redeploy after changing). Variables in `netlify.toml` are **not** seen by functions.
- `context.waitUntil(promise)` for logging and usage writes after the response.
- **Every `/api/*` function checks the session first** (except login), then validates input, then acts. Return JSON errors with no stack traces.

Details: `docs/05-architecture.md`, `docs/00-official-docs-digest.md`.
