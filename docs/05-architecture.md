# 05 — Architecture: static Netlify site + Netlify Functions

Updated 2026-12-13 for Supabase Auth ([adr/0003](adr/0003-supabase-auth.md)),
per-product deal-search fan-out ([adr/0002](adr/0002-deal-search-fan-out.md))
and manual-only searches (D5). Decision records: [adr/](adr/README.md).

## Overview

```
 Phone / desktop (installed PWA)
   │  static HTML/CSS/JS from Netlify CDN  (no secrets, no API keys, no Supabase tokens)
   │  fetch('/api/...') with HttpOnly session cookies (Supabase access token)
   ▼
 Netlify Functions (Node, TypeScript, v2 handler: (req: Request, context) => Response)
   │  every function: verify Supabase JWT (JWKS, ES256, iss, aud) → role from profiles → 401/403
   ├─ sync  (≤60 s)   auth (/api/auth/*), me, catalog CRUD, price entry, history, job status, agent list, approve
   ├─ stream (≤60 s)  agent chat (Agent Console, super_admin only)
   └─ background (≤15 min)  deal-search-run (one per product, ADR 0002), alert-send
      (no scheduled functions: deal searches are manual only, D5)
   │
   ├─► Supabase Auth + profiles table              SUPABASE_URL + SUPABASE_PUBLISHABLE_KEY only (no secret key)
   ├─► Claude API (Messages API + web search)     key: ANTHROPIC_API_KEY
   ├─► GitHub REST API (commit approved changes)    key: GITHUB_TOKEN (fine-grained, 1 repo)
   ├─► Open Food Facts (UPC lookup)                  no key; custom User-Agent
   └─► Netlify Blobs (data)                          configured automatically inside Functions
                                     │
 GitHub main branch ── push ──► Netlify build & deploy (continuous deployment)
```

Static site + functions keeps everything on one Netlify project: functions
are versioned, built and deployed with the site, get deploy previews and
instant rollbacks.

## Netlify facts the design depends on

| Fact | Value / rule |
|---|---|
| Function file location | `netlify/functions/*.mts` (TypeScript) with `export const config = { path: "/api/..." }` |
| Default memory | 1024 MB (configurable 1024–4096 MB) |
| Sync / streaming limit | 60 s; streaming response ≤ 20 MB |
| Background limit | 15 min, immediate 202 to caller, retries after 1 and 2 min on error, payload ≤ 256 KB |
| Scheduled limit | 30 s; cron in UTC; only runs on the published deploy; no payload; "Run now" button for testing |
| Buffered payload | 6 MB request/response |
| Rate limiting in code | `config.rateLimit = { windowSize, windowLimit, aggregateBy: ["ip", "domain"], action: "rate_limit" }` |
| Env vars in functions | `process.env.NAME`; must include the **Functions** scope; values taken **at deploy time** (redeploy after changing); variables in `netlify.toml` are **not** available to functions |
| `context.waitUntil()` | Finish small work (logging, usage accounting) after the response is sent, within the function's limit |

## Data storage: Netlify Blobs

Key facts: key-value object store; `getStore(name)` inside functions needs no
credentials; **eventual consistency by default** (updates propagate within 60 s)
with opt-in **strong** consistency per store or per read; **last write wins**,
no locking; keys ≤ 600 bytes; objects ≤ 5 GB; metadata ≤ 2 KB; `list({ prefix })`
for range-like reads; `setJSON(key, value, { onlyIfNew, onlyIfMatch })` for
conditional writes.

Design to avoid write conflicts: **one record per key, append-only history**.

| Store | Key pattern | Value | Consistency |
|---|---|---|---|
| `products` | `p/{productId}` | name, brand, UPC, size, category, vend price, target cost | eventual |
| `prices` | `h/{productId}/{isoTimestamp}-{rand}` | one observation in the one deal format (integer cents, `fulfillment` incl. `unknown`, `source`, `status`, `checkedAt`, `costPerUnitHc` in 1/100 cent; [02](02-deal-finder-agent.md#one-deal-format-owner-approved-a15-2026-12-13)) | eventual |
| `prices` | `latest/{productId}/{store}` | most recent observation per store (overwrite) | eventual |
| `watch` | `w/{productId}` | alert threshold (cost/unit or % drop), stores | eventual |
| `alerts` | `a/{isoTimestamp}-{productId}` | alert record shown in-app | eventual |
| `push` | `s/{hash(endpoint)}` | PushSubscription JSON | eventual |
| `deal-jobs` | `job/{jobId}`, `job/{jobId}/t/{productId}` | job, then one task per product with checkpoint, results, usage, errors (ADR 0002) | **strong** |
| `proposals` | `{proposalId}` | agent change proposal (see 06) | **strong** |
| `usage` | `day/{yyyy-mm-dd}`, `month/{yyyy-mm}`, `user/{userId}/{yyyy-mm-dd}` | token/search/$ counters, per-user quotas (`userId` = verified JWT `sub`) | **strong** + `onlyIfMatch` (ETag) retry loop |

No `sessions` store: Supabase Auth holds sessions (ADR 0003). The only
Supabase table is `public.profiles` (id, role, display_name, created_at).

If reporting needs grow (SQL queries across thousands of observations),
consider Netlify's database offering or an external Postgres; Blobs is
enough for one operator's catalog.

## Price history and alerts flow

1. New observation arrives (owner entry, receipt, accepted agent lead, or sweep).
2. Function computes landed cost per unit and profit (doc 03) and writes
   `h/...` and `latest/...`.
3. Compare to the product's previous best (`latest/*` across stores) and the
   watch threshold. If it beats the threshold → write an `alerts` record and
   call the alert sender (Web Push to all subscriptions).
4. **No daily sweep** (D5: manual deal searches only). The owner starts a
   search; it fans out per product (ADR 0002) and records **leads** (not
   confirmed prices) with `source: "agent_lead"`.

## Repository layout (proposed)

```
/                      static site root (or /src → built into /dist)
  index.html, manifest.webmanifest, sw.js, icons/, css/, js/
/netlify/functions/    API (TypeScript .mts)
  _lib/                auth.ts (Supabase JWT guard + role), supabase.ts (per-request client, cookies),
                       budget.ts, blobs.ts, claude.ts, github.ts, money.ts, validate.ts
  auth-*.mts           /api/auth/* routes (ADR 0003 §4)
/supabase/migrations/  SQL for profiles, RLS and triggers (from knowledge/supabase-auth-engineer/examples/profiles-migration.sql)
  _generated/agents.json   built from .claude/agents/*.md at build time
/.claude/agents/       agent definitions (Markdown + YAML frontmatter)
/scripts/build-agents.mjs  parses .claude/agents → agents.json
/tests/                unit (money math, validation), API, e2e (Playwright)
/docs/                 this folder
netlify.toml           build command, publish dir, headers (CSP), functions settings
```

## Environment variables (Netlify UI → Functions scope; never in the browser bundle)

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API (use a key from a dedicated Console workspace with a spend limit) |
| `GITHUB_TOKEN` | Fine-grained PAT, this repo only, Contents read/write |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | Commit target (e.g. `main`) |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` (preview and production values differ, ADR 0003 §10) |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` only. **No Supabase secret or `service_role` key exists anywhere** |
| `INTERNAL_JOB_SECRET` | Second proof on sync → background calls (with the user's token, ADR 0002) |
| `VAPID_PRIVATE_KEY` (+ public key) | Web Push |
| `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD` | App-level spend caps (env vars only, never data files, D5) |
| `AGENTS_ENABLED` | Kill switch for all agent calls |
| `OFF_CONTACT` | Contact for the Open Food Facts User-Agent (`RoyalReplenishDeals/1.0 (<contact>)`, built in code) |

Removed with ADR 0003: `SESSION_SECRET`, `OWNER_PASSWORD_HASH`.
Production-only (not set for deploy previews): `ANTHROPIC_API_KEY`,
`GITHUB_TOKEN`, `INTERNAL_JOB_SECRET`, `VAPID_PRIVATE_KEY`; previews get
`AGENTS_ENABLED=false` and the preview Supabase project. Details:
`knowledge/netlify-engineer/docs/environment-variables.md`.

Front-end build tools expose variables with certain prefixes to the browser
(e.g. `VITE_*`); never give a secret such a prefix.

## Routes and who may call them (ADR 0003 §4 and §7)

| Route | Type | Role |
|---|---|---|
| `/api/auth/signup`, `/login`, `/forgot`, `/confirm`, `/google`, `/callback` | sync | public (rate-limited, Origin check on POST) |
| `/api/auth/logout`, `/refresh`, `/reset`, `/mfa/*` | sync | signed in |
| `/api/me` | sync | signed in (`user` or `super_admin`) |
| `/api/products*`, `/api/prices*`, `/api/history*`, `/api/watch*`, `/api/alerts*`, `/api/settings` | sync | `super_admin` (until the owner decides Q22) |
| `/api/push/subscribe` | sync | `super_admin` |
| `/api/deal-search`, `/api/deal-jobs/:id` | sync | `super_admin` (Q21) |
| `/api/deal-search-run`, `/api/alert-send` | background | `super_admin` token + `x-internal-secret` |
| `/api/agents`, `/api/agents/:name/chat` | sync / stream | `super_admin` |
| `/api/proposals/:id`, `/api/proposals/:id/approve` | sync | `super_admin`; approve also needs MFA step-up |

Front-end screens: Log in, Sign up, Check your email, Forgot password, Set new
password, No access (for `user`), then the app tabs and the Agents page for
`super_admin` only. The UI hides what a role can't use, but the functions
enforce it.

## Owner setup steps (once, before the first deploy that uses login)

Do these in order. Use placeholders in any note you keep; never paste a key
into the repo, a chat or a prompt.

1. **Supabase project (production):** create it, then in API Keys create a
   **publishable key** (`sb_publishable_...`). Don't create a secret key.
2. **Signing key:** in JWT Signing Keys, make sure the key in use is **ES256**
   (rotate from the legacy secret to the standby ES256 key if needed; wait
   about 20 minutes after rotating before testing).
3. **Auth settings:** Email provider on, **Confirm email on**, JWT expiry
   1 hour, refresh token reuse detection left on.
4. **URL Configuration:** Site URL = the production address. Redirect URLs =
   exact `https://<site>/api/auth/callback` and `https://<site>/api/auth/confirm`.
   No `netlify.app` wildcards in the production project.
5. **Email templates** (Confirm signup, Reset password): point the link at
   `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=email`
   (and `type=recovery&next=/reset-password` for reset).
6. **Google:** in Google Cloud, Google Auth Platform: Audience, scopes
   `openid`, `userinfo.email`, `userinfo.profile`, Branding (app name
   without "Google", support email, privacy policy link). Create an OAuth
   client of type **Web application**: JavaScript origin = the site address;
   redirect URI = the Supabase callback shown on the Supabase Google provider
   page. Paste the Google client ID and client secret **into Supabase only**.
7. **Database:** run `supabase/migrations/..._profiles.sql` (today:
   `knowledge/supabase-auth-engineer/examples/profiles-migration.sql`) in the SQL editor.
8. **Netlify env vars** (Functions scope, production): `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY`. Redeploy.
9. **First login:** sign up in the app with your email (or Google), confirm
   the email, then in the Supabase SQL editor run
   `update public.profiles set role = 'super_admin' where id = (select id from auth.users where email = '<your email>' and email_confirmed_at is not null);`
   It must say 1 row changed. Your account screen shows your user ID; it must match.
10. **MFA:** in the app, set up an authenticator app (needed for Approve, Q23).
11. **Preview project:** repeat steps 1 to 5 and 7 in a second Supabase
    project for deploy previews, and set its URL and publishable key as the
    deploy-preview values in Netlify.

## Security headers (netlify.toml or `_headers`)

`Content-Security-Policy` (`default-src 'self'; connect-src 'self';
img-src 'self' data: https://images.openfoodfacts.org; script-src 'self';
style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`).
`connect-src` stays `'self'` with Supabase: the browser only calls `/api`;
Supabase and Google are reached by top-level redirects ("Continue with Google"
is a link to `/api/auth/google`, not a form). Function responses set their
own headers (Netlify header rules don't apply to functions), including
`Cache-Control: no-store` on every `/api/auth/*` and `/api/me` response.
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (deny camera unless barcode scanning is added). Render
all model output and product names as text, never as HTML.

## Sources

- Supabase Auth, keys, RLS and Google notes (with their official links): `knowledge/supabase-auth-engineer/docs/`

- Netlify Functions overview: https://docs.netlify.com/build/functions/overview/
- Functions API reference (handler, Context, `config`, `rateLimit`, streaming, `waitUntil`): https://docs.netlify.com/build/functions/api/
- Functions configuration (defaults and limits table): https://docs.netlify.com/build/functions/configuration/
- Background functions: https://docs.netlify.com/build/functions/background-functions/
- Scheduled functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Environment variables and functions: https://docs.netlify.com/build/functions/environment-variables/
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Open Food Facts API: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/
