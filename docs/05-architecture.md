# 05 — Architecture: static Netlify site + Netlify Functions

## Overview

```
 Phone / desktop (installed PWA)
   │  static HTML/CSS/JS from Netlify CDN  (no secrets, no API keys)
   │  fetch('/api/...') with session cookie
   ▼
 Netlify Functions (Node, TypeScript, v2 handler: (req: Request, context) => Response)
   ├─ sync  (≤60 s)   auth, catalog CRUD, price entry, history, job status, agent list, approve
   ├─ stream (≤60 s)  agent chat (Agent Console)
   ├─ background (≤15 min)  deal-search-run, price-sweep-run, alert-send
   └─ scheduled (≤30 s)     daily-sweep trigger → enqueues background jobs
   │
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
| `prices` | `h/{productId}/{isoTimestamp}-{rand}` | one observation (store, prices, pack, shipping, fulfillment, membership, url, source, checked_at, computed cost/unit) | eventual |
| `prices` | `latest/{productId}/{store}` | most recent observation per store (overwrite) | eventual |
| `watch` | `w/{productId}` | alert threshold (cost/unit or % drop), stores | eventual |
| `alerts` | `a/{isoTimestamp}-{productId}` | alert record shown in-app | eventual |
| `push` | `s/{hash(endpoint)}` | PushSubscription JSON | eventual |
| `deal-jobs` | `{jobId}` | status, results, usage, errors | **strong** |
| `proposals` | `{proposalId}` | agent change proposal (see 06) | **strong** |
| `usage` | `day/{yyyy-mm-dd}`, `month/{yyyy-mm}` | token/search/$ counters | **strong** + `onlyIfMatch` (ETag) retry loop |
| `sessions` | `{sessionId}` | login session (if not using Netlify Identity) | **strong** |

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
4. **Daily sweep:** scheduled function (`@daily` or a cron in UTC, e.g.
   `0 11 * * *` ≈ 6–7 AM Eastern) lists the watch list and POSTs batches to
   the background `price-sweep-run` function with header
   `x-internal-secret: $INTERNAL_JOB_SECRET`; the background function runs
   the deal-finder agent per batch and records **leads** (not confirmed
   prices) unless the owner chooses to auto-accept from specific sources.

## Repository layout (proposed)

```
/                      static site root (or /src → built into /dist)
  index.html, manifest.webmanifest, sw.js, icons/, css/, js/
/netlify/functions/    API (TypeScript .mts)
  _lib/                auth.ts, budget.ts, blobs.ts, claude.ts, github.ts, money.ts, validate.ts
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
| `SESSION_SECRET` | Signs session cookies (if not using Netlify Identity) |
| `OWNER_PASSWORD_HASH` | scrypt/argon2 hash of the owner password (if not using Netlify Identity) |
| `INTERNAL_JOB_SECRET` | Authenticates scheduled → background calls |
| `VAPID_PRIVATE_KEY` (+ public key) | Web Push |
| `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD` | App-level spend caps |
| `OFF_USER_AGENT` | `RoyalReplenishDeals/1.0 (contact)` for Open Food Facts |

Front-end build tools expose variables with certain prefixes to the browser
(e.g. `VITE_*`); never give a secret such a prefix.

## Security headers (netlify.toml or `_headers`)

`Content-Security-Policy` (`default-src 'self'; connect-src 'self';
img-src 'self' data: https:; script-src 'self'; frame-ancestors 'none'`),
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Permissions-Policy` (deny camera unless barcode scanning is added). Render
all model output and product names as text, never as HTML.

## Sources

- Netlify Functions overview: https://docs.netlify.com/build/functions/overview/
- Functions API reference (handler, Context, `config`, `rateLimit`, streaming, `waitUntil`): https://docs.netlify.com/build/functions/api/
- Functions configuration (defaults and limits table): https://docs.netlify.com/build/functions/configuration/
- Background functions: https://docs.netlify.com/build/functions/background-functions/
- Scheduled functions: https://docs.netlify.com/build/functions/scheduled-functions/
- Environment variables and functions: https://docs.netlify.com/build/functions/environment-variables/
- Netlify Blobs: https://docs.netlify.com/build/data-and-storage/netlify-blobs/
- Open Food Facts API: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/
