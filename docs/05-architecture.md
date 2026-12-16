# 05 — Architecture: static Netlify site + Netlify Functions

Updated 2026-12-13 for Supabase Auth ([adr/0003](adr/0003-supabase-auth.md)),
per-product deal-search fan-out ([adr/0002](adr/0002-deal-search-fan-out.md))
and manual-only searches (D5). Amended 2026-12-13 after the security and QA
reviews (owner setup steps, route guards, headers, layout), and again for the
v1 build ([adr/0004](adr/0004-build-dev-overrides-knowledge-conversations.md),
[10-build-plan.md](10-build-plan.md) §1: build to `dist/`, the full route
list, the `conversations` store, dev-only upstream overrides). Decision records: [adr/](adr/README.md).

## Overview

```
 Phone / desktop (installed PWA)
   │  static HTML/CSS/JS from Netlify CDN  (no secrets, no API keys, no Supabase tokens)
   │  fetch('/api/...') with HttpOnly session cookies (Supabase access token)
   ▼
 Netlify Functions (Node, TypeScript, v2 handler: (req: Request, context) => Response)
   │  every function: verify Supabase JWT (JWKS, ES256, iss, aud) → role from profiles → 401/403
   ├─ sync  (≤60 s)   auth (/api/auth/*), me, products, deals, prices, history, settings, favorites,
   │                  alerts, trip, lookup, push key/subscribe, job start/status/continue,
   │                  agent list, proposals, approve, reject, usage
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

**Previews never touch production data (Vera B21).** Netlify Blobs stores
opened with `getStore()` are shared by every deploy of the site, so a deploy
preview or branch deploy would read and write production prices, settings and
push subscriptions. Rule: only one helper, `netlify/functions/_lib/blobs.ts`
`openStore(name, context)`, imports `@netlify/blobs` (a unit test enforces it).
Production (`context.deploy.context === 'production'`) opens `getStore(name)`;
`deploy-preview` and `branch-deploy` open `getDeployStore(name)` (deploy-scoped,
starts empty, strong reads per call); a missing or unknown context throws → 503.
ASSUMPTION: the field name and strong reads in deploy stores; Remy confirms on the
first preview. Fallback if not: site-wide store `dp-${deployId}-${name}`. Also:
branch deploys off, no previews for fork PRs. Remaining risk: hostile function
code in a preview could still call `getStore()` directly, so a branch that
touches `netlify/functions/**` gets no PR (and no preview) until security review
passes (owner question Q26).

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
| `prices` | `latest/{productId}/{storeKey}` | most recent observation per store (overwrite); `storeKey` = `normalizeStore(store)` | eventual |
| `watch` | `w/{productId}` | favorite: `restockQty` (the restock list is the favorites with a quantity), alert threshold (cost/unit or % drop), stores | eventual |
| `alerts` | `a/{isoTimestamp}-{productId}` | alert record shown in-app | eventual |
| `push` | `s/{hash(endpoint)}` | PushSubscription JSON | eventual |
| `deal-jobs` | `job/{jobId}`, `job/{jobId}/t/{productId}` | job, then one task per product with checkpoint, results, usage, errors (ADR 0002) | **strong** |
| `proposals` | `prop/{proposalId}` | agent change proposal (see 06) | **strong** |
| `settings` | `settings` (one key) | stores, membership flags, counties and divisors, card fee and other per-machine fees; edited by the owner through `/api/settings`; never budgets (env vars, D5) | **strong** + `onlyIfMatch` |
| `usage` | `day/{yyyy-mm-dd}`, `month/{yyyy-mm}`, `user/{userId}/{yyyy-mm-dd}` | token/search/$ counters, per-user quotas (`userId` = verified JWT `sub`) | **strong** + `onlyIfMatch` (ETag) retry loop |
| `conversations` | `c/{userId}/{conversationId}` | one Console chat: messages kept exactly, turn count (cap 30), `closed` (ADR 0004) | **strong**, `onlyIfNew` then `onlyIfMatch` |

Value shapes: `netlify/functions/_lib/types.ts`. Records that can be sample
data carry `sample: true` and are loaded only into local or dev stores.

No `sessions` store: Supabase Auth holds sessions (ADR 0003). The only
Supabase table is `public.profiles` (id, role, display_name, created_at).

If reporting needs grow (SQL queries across thousands of observations),
consider Netlify's database offering or an external Postgres; Blobs is
enough for one operator's catalog.

## Price history and alerts flow

1. New observation arrives (owner entry, receipt, or an agent lead the owner
   accepted from a manual search; there is no sweep, D5).
2. Function computes landed cost per unit and profit (doc 03) and writes
   `h/...` and `latest/...`.
3. Compare to the product's previous best (`latest/*` across stores) and the
   watch threshold. If it beats the threshold → write an `alerts` record and
   call the alert sender (Web Push to all subscriptions).
4. **No daily sweep** (D5: manual deal searches only). The owner starts a
   search; it fans out per product (ADR 0002) and records **leads** (not
   confirmed prices) with `source: "agent_lead"`.

## Repository layout (decided for v1, ADR 0004)

```
/src/                  front end: plain HTML, CSS and ES modules, no framework (ADR 0004)
  index.html, login.html, how-it-works.html, resources.html, offline.html,
  manifest.webmanifest, sw.js, icons/, css/, js/, strings/, content/
  agents.html          HTML entry of the Agent Console      ┐ on the Console deny list
  console/             Agents page, chat, diff view, Approve ┘ (doc 06 §4)
                       dialog, authenticator-code prompt
/data/                 front-end seed and display data only; no function reads it (doc 06 §4)
/dist/                 build output, the publish folder (git-ignored)
/netlify/functions/    API: TypeScript .mts entries, .ts modules, explicit .ts imports
  _lib/                types, http, env, auth, supabase, blobs, upstream, money, claude, budget,
                       github, path-policy, agents, settings, catalog, alerts, validate, stores,
                       off, deal-prompt, push (owners: 10-build-plan.md §1)
  _generated/agents.json   built from .claude/agents/*.md + skills + knowledge (git-ignored, never in dist/)
  auth-*.mts           /api/auth/* routes (ADR 0003 §4)
/supabase/migrations/  SQL for profiles, RLS and triggers
/.claude/agents/       agent definitions (Markdown + YAML frontmatter)
/scripts/              build.mjs, build-agents.mjs, dev.mjs, secret-scan.mjs, seed-dev.mjs, preview-gate.sh
/tests/                unit/ and api/ (Vitest), e2e/ (Playwright 1.63.0, Chromium), mocks/, fixtures/, helpers/
/docs/                 this folder
netlify.toml           build command, publish dir, headers (CSP), functions settings
package.json           exact pins; npm scripts build, dev, test, test:e2e, typecheck, scan, agents, seed:dev
```

**Front end in `src/`, not the repo root (decided 2026-12-13).** The
Console's allow-list is `src/**` (doc 06 §4), so a root-level front end
couldn't be edited at all, and the Console deny needs fixed paths
(`src/agents.html`, `src/console/**`). Rejected: front end at the root (mixes
app files with config and agent files and makes the allow-list harder to read).
Trade-off accepted: one more folder level in every front-end path.

## Environment variables (Netlify UI → Functions scope; never in the browser bundle)

| Name | Purpose |
|---|---|
| `ANTHROPIC_API_KEY` | Claude API (use a key from a dedicated Console workspace with a spend limit) |
| `GITHUB_TOKEN` | Fine-grained PAT, this repo only, Contents read/write |
| `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH` | Commit target (e.g. `main`) |
| `SUPABASE_URL` | `https://<project-ref>.supabase.co` (preview and production values differ, ADR 0003 §10) |
| `SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_...` only. **No Supabase secret or `service_role` key exists anywhere** |
| `INTERNAL_JOB_SECRET` | Second proof on sync → background calls (with the user's token, ADR 0002) |
| `APP_ORIGIN` | The site's own origin (`https://<site>`); the sync function builds the background-function URL from it, never from the `Host` header (ADR 0002). ASSUMPTION: an explicit variable until Remy confirms whether Netlify's built-in `URL` is readable at function runtime |
| `VAPID_PRIVATE_KEY` (+ public key) | Web Push |
| `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD` | App-level spend caps (env vars only, never data files, D5) |
| `AGENTS_ENABLED` | Kill switch for all agent calls |
| `PUBLIC_BROWSE` | Exactly `true` turns on temporary read-only public browsing (`/api/public/*`, `public-browse.mts`, `_lib/browse.ts`): Deals and product details with an allow-listed set of fields. Missing or anything else: owner-only, and `/api/public/*` answers 404. Owner request 2026-12-16 (docs/08) |
| `OFF_CONTACT` | Contact for the Open Food Facts User-Agent (`RoyalReplenishDeals/1.0 (<contact>)`, built in code) |
| `DEV_UPSTREAM_SUPABASE_URL`, `DEV_UPSTREAM_ANTHROPIC_URL`, `DEV_UPSTREAM_GITHUB_URL`, `DEV_UPSTREAM_OFF_URL` | **Local dev only, never set in Netlify.** Mock base URLs, read only in the dev context and only if the host is loopback, else 503 (ADR 0004 §2, `_lib/upstream.ts`) |

Removed with ADR 0003: `SESSION_SECRET`, `OWNER_PASSWORD_HASH`.
**The auth guard refuses to start** if any env var name matches
`/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`, or any value starts with
`sb_secret_` or is a JWT with `role: "service_role"` (ADR 0003 §2).
Production-only (not set for deploy previews): `ANTHROPIC_API_KEY`,
`GITHUB_TOKEN`, `INTERNAL_JOB_SECRET`, `VAPID_PRIVATE_KEY`; previews get
`AGENTS_ENABLED=false`, the preview Supabase project and deploy-scoped Blobs stores only (never the production stores; see Data storage). Details:
`knowledge/netlify-engineer/docs/environment-variables.md`.

Front-end build tools expose variables with certain prefixes to the browser
(e.g. `VITE_*`); never give a secret such a prefix.

## Routes and who may call them (ADR 0003 §4 and §7; v1 list from 10-build-plan.md §1)

| Route | Type | Role | Owner |
|---|---|---|---|
| `/api/auth/signup`, `/login`, `/forgot`, `/confirm`, `/google`, `/callback` | sync | public (rate-limited, Origin check on POST; `/confirm` GET only shows a Continue page, the POST signs in) | Nora |
| `/api/auth/logout`, `/refresh`, `/reset`, `/mfa/*` | sync | signed in (`/refresh`: refresh cookie) | Nora |
| `/api/me` | sync | signed in (`user` or `super_admin`); returns only the caller's own role | Nora |
| `GET/POST /api/products[?q=]`, `GET/PUT /api/products/:id` | sync | `super_admin` at `aal2` | Leo |
| `GET /api/deals[?productId=]` (computed views, sorted by cost per unit) | sync | `super_admin` at `aal2` | Leo |
| `POST /api/prices`, `POST /api/prices/:id/confirm` | sync | `super_admin` at `aal2` | Leo |
| `GET /api/history/:productId` | sync | `super_admin` at `aal2` | Leo |
| `GET/PUT /api/settings` | sync | `super_admin` at `aal2` | Leo |
| `GET/PUT/DELETE /api/favorites[/:productId]` (the `watch` store) | sync | `super_admin` at `aal2` | Leo |
| `GET /api/alerts`, `POST /api/trip` (read-only math; POST for the body) | sync | `super_admin` at `aal2` | Leo |
| `GET /api/lookup/:upc` (Open Food Facts) | sync | `super_admin` at `aal2` | Miles |
| `POST /api/deal-search`, `GET /api/deal-jobs/:id` (read-only), `POST /api/deal-jobs/:id/continue` | sync | `super_admin` at `aal2` (Q21, Q24, ADR 0002) | Miles |
| `GET /api/push/key`, `POST /api/push/subscribe` | sync | `super_admin` at `aal2` | Kai |
| `/api/deal-search-run`, `/api/alert-send` | background | `super_admin` token (the only routes that accept `Authorization: Bearer`) + `x-internal-secret` | Miles, Kai |
| `GET /api/agents`, `POST /api/agents/:name/chat` | sync / stream | `super_admin` at `aal2` | Otto |
| `GET /api/proposals[/:id]` (with diff), `POST /api/proposals/:id/reject`, `GET /api/usage` | sync | `super_admin` at `aal2` | Otto |
| `POST /api/proposals/:id/approve` | sync | `super_admin` at `aal2`, plus a TOTP code in the request (N29) under 5 minutes old and a live `getUser()` | Otto |

Every function export is wrapped in `guarded(...)` or `publicRoute(...)`
(`_lib/auth.ts`); a unit test fails on any route without one. Data routes
send `dataHeaders()` (N28). The old names `/api/watch*` are now
`/api/favorites*` (same `watch` store).

`aal2` on every `super_admin` route is the Q24 working default (ASSUMPTION,
pending the owner, ADR 0003 §8). Every role is read from `profiles` by the
guard; a `role` in a request body or in sign-up metadata is ignored.

Front-end screens: Log in, Sign up, Check your email, Forgot password, Set new
password, No access (for `user`), then the app tabs and the Agents page for
`super_admin` only. The UI hides what a role can't use, but the functions
enforce it.

## Owner setup steps (once, before the first deploy that uses login)

Do these in order. Use placeholders in any note you keep; never paste a key
into the repo, a chat or a prompt. Dashboard labels below are
`ASSUMPTION:` (taken from the docs as of 2026-12; Supabase renames things).
Rewritten 2026-12-13 after the security review (Vera B1, S4, S8).

**Why the order matters.** Registration is open and your email address is
public. If sign-ups were on before your account existed, someone could sign
up **with your email and their own password**. Supabase would email you a
confirm link, and clicking it would confirm **their** password on an account
with your address. So: sign-ups stay off until you have created your own
account in the dashboard, promoted it by its ID, and signed in with your own
password.

1. **Supabase project (production) and keys:** create the project. In API
   Keys, create a **publishable key** (`sb_publishable_...`). If a secret key
   already exists, **delete it** (ASSUMPTION: new projects may come with a
   default one). Under the legacy API keys, **disable the legacy `anon` and
   `service_role` keys**. Don't create a secret key.
2. **Signing key:** in JWT Signing Keys, rotate from the legacy secret to the
   standby **ES256** key so ES256 is in use. Note the time. Wait about
   20 minutes before testing. The legacy JWT secret is revoked later, in step 13.
3. **Auth settings:**
   - **New sign-ups off** for now ("Allow new users to sign up").
   - Email provider on, **Confirm email on**, **Confirm phone on** (so a
     sign-up with an existing email gets the same answer as a new one).
   - Minimum password length **12** (ASSUMPTION, ADR 0003 §9).
   - **Anonymous sign-ins off.**
   - JWT expiry 1 hour; refresh token reuse detection left on.
   - MFA: **TOTP enrollment on** for now (turned off in step 10).
4. **URL Configuration:** Site URL = the production address. Redirect URLs =
   exact `https://<site>/api/auth/callback` and `https://<site>/api/auth/confirm`.
   No `netlify.app` wildcards in the production project.
5. **Email templates** (Confirm signup, Reset password): point the link at
   `{{ .SiteURL }}/api/auth/confirm?token_hash={{ .TokenHash }}&type=email`
   (and `type=recovery&next=/reset-password` for reset). The link opens a
   Continue page; the sign-in happens on the button press (ADR 0003 §4).
6. **Database:** run `supabase/migrations/..._profiles.sql` (today:
   `knowledge/supabase-auth-engineer/examples/profiles-migration.sql`) in the SQL editor.
7. **Your account, created in the dashboard (right after the migration,
   while sign-ups are still off):** Authentication → Users → **Add user** →
   Create new user. Enter your email and a **strong new password** you have
   never used anywhere else, and tick **Auto Confirm User**. If Supabase says
   the email already exists, **delete that user first**: you didn't create
   it. Then add yours.
8. **Grant `super_admin` by ID, never by email.** Copy your user's ID (UUID)
   from the Users list, then in the SQL editor run
   `update public.profiles set role = 'super_admin' where id = '<your user id>';`
   It must say **1 row** changed. Then run
   `select count(*) from auth.users where lower(email) = lower('<your email>');`
   It must return **1**. Last,
   `select id, role from public.profiles where role = 'super_admin';`
   must list exactly one row, with your ID. If any check is wrong, stop and ask Nora.
9. **Netlify env vars** (Functions scope, production): `SUPABASE_URL`,
   `SUPABASE_PUBLISHABLE_KEY`, `APP_ORIGIN`. Redeploy.
10. **First sign-in and MFA:** sign in to the app **with your own password**
    (this proves the account is yours; it's also a pre-launch check in
    doc 07). Set up the authenticator app **at once**. Then in Supabase turn
    **TOTP enrollment off** (leave verification on), so no script or person
    can add a second factor; factors change only in the dashboard.
11. **Custom SMTP:** set up your own email sender in Supabase before anyone
    else can register. The default service sends only about 2 emails an
    hour, which can't serve sign-up and reset emails.
12. **Google, then open registration:** in Google Cloud, Google Auth Platform:
    Audience, scopes `openid`, `userinfo.email`, `userinfo.profile`, Branding
    (app name without "Google", support email, privacy policy link). Create an
    OAuth client of type **Web application**: JavaScript origin = the site
    address; redirect URI = the Supabase callback shown on the Supabase Google
    provider page. Paste the Google client ID and client secret **into
    Supabase only**. Then turn **new sign-ups on**.
13. **Revoke the legacy JWT secret:** at least **1 hour 15 minutes** after the
    ES256 rotation in step 2 (every token signed the old way has expired by
    then), revoke the legacy JWT secret in JWT Signing Keys.
14. **Preview project:** repeat steps 1 to 6, 11 and 13 in a second Supabase
    project for deploy previews, and set its URL and publishable key as the
    deploy-preview values in Netlify. Test accounts there are made the same
    way (dashboard, promote by ID).

**If you already signed up through the app** (before reading this): don't
promote that account. An attacker may have pre-registered your email and added
their own authenticator to it. Delete that user in Authentication → Users and
create yours as in step 7, then continue from step 8.

## Security headers (netlify.toml or `_headers`)

`Content-Security-Policy` (`default-src 'self'; connect-src 'self';
img-src 'self' data: https://images.openfoodfacts.org; script-src 'self';
style-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`).
`connect-src` stays `'self'` with Supabase: the browser only calls `/api`;
Supabase and Google are reached by top-level redirects ("Continue with Google"
is a link to `/api/auth/google`, not a form).
`X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`,
`Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` (deny camera
unless barcode scanning is added), and `Strict-Transport-Security` once the
site has a custom domain (ASSUMPTION: `max-age=31536000`; no `preload` until
the owner decides; Remy sets it, Vera N17).

**Function responses set their own headers** (Netlify header rules don't apply
to functions): every function sends `X-Content-Type-Options: nosniff`; every
`/api/auth/*` and `/api/me` response also sends `Cache-Control: no-store`; the
confirm Continue page sends its own CSP (ADR 0003 §11). Render all model
output, product names and `display_name` as text, never as HTML.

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
