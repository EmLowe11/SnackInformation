# Snack Deal Finder

A PWA for **Royal Replenish, LLC** (vending in Sanford and north Orlando, FL). It shows the real
cost per unit and the profit per item for each snack and drink, where to buy it, and a button to
the store page. It also keeps price history and favorites with price-drop alerts, plans a best trip, and has an
**Agents** page (the Agent Console) where the owner chats with the 16 project agents and approves
their code changes.

- Front end: static HTML, CSS and JS in `src/`, built to `dist/`.
- Server: Netlify Functions in `netlify/functions/` (`/api/*`). Data: Netlify Blobs.
- Login and roles: Supabase Auth (email and password, Continue with Google, authenticator app).
  Only `super_admin` can use the app and the Agents page.
- How the team works: `CLAUDE.md`. Design and decisions: `docs/` (start at `docs/README.md`).

## Run it locally

Requires Node 22. No accounts or keys are needed: Supabase, Claude and GitHub are local mocks.

```bash
npm ci
```

```bash
npm run dev
```

This opens the app at http://localhost:8888 with sample data (product names end in "(sample)").
Log in as `owner@example.test` with password `test-password-owner-12345`. The authenticator code
comes from the base32 secret `JBSWY3DPEHPK3PXP`: add it to any authenticator app. These are fake test values that live only in
`tests/mocks/supabase-mock.mjs`.

```bash
npm test
```

```bash
npm run dev -- --port-base 9500
```

```bash
E2E_PORT_BASE=9500 E2E_SUPABASE_MOCK_URL=http://localhost:9501 E2E_ANTHROPIC_MOCK_URL=http://localhost:9502 E2E_GITHUB_MOCK_URL=http://localhost:9503 npx playwright test --trace off
```

`npm test` runs the unit and function tests (Vitest). The last command runs the browser tests
(Playwright, Chromium) against the dev server started by the command before it.

## Deploy to Netlify

1. **Supabase** (one project for production; a second one for previews is recommended):
   - Run `supabase/migrations/20261213000000_profiles_roles.sql` in the SQL editor.
   - Under Authentication: keep **Confirm email** on, turn on **TOTP** multi-factor, add the
     Google provider, and set the redirect allow list to exactly
     `https://YOUR-SITE.netlify.app/api/auth/callback` and `https://YOUR-SITE.netlify.app/api/auth/confirm`.
   - Sign up in the app once, then make yourself the owner in the SQL editor:
     `update public.profiles set role = 'super_admin' where email = 'you@example.com';`
   - Copy the **project URL** and the **publishable key**. Never copy the secret or
     `service_role` key anywhere.
2. **GitHub token** for Approve: a fine-grained token for this repository only, with
   **Contents: Read and write** and nothing else.
3. **Netlify**: Add new site → Import from GitHub → this repo. Build settings come from
   `netlify.toml` (build `npm run build`, publish `dist`, functions `netlify/functions`).
4. **Environment variables** (Site configuration → Environment variables). Set each with
   the **Functions** scope. Never use a browser prefix such as `VITE_`.

   | Name | Value | Contexts |
   |---|---|---|
   | `SUPABASE_URL` | Supabase project URL | all (preview project for previews) |
   | `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key (`sb_publishable_…`) | all |
   | `APP_ORIGIN` | `https://YOUR-SITE.netlify.app` | production |
   | `ANTHROPIC_API_KEY` | Claude API key (a workspace with a spend limit) | production only, secret |
   | `GITHUB_TOKEN` | the fine-grained token from step 2 | production only, secret |
   | `GITHUB_OWNER` / `GITHUB_REPO` / `GITHUB_BRANCH` | repo owner, repo name, `main` | production |
   | `DAILY_BUDGET_USD` / `MONTHLY_BUDGET_USD` | Claude spend caps, e.g. `5` and `50` | production |
   | `AGENTS_ENABLED` | `true` to turn the Agents page on (anything else is the kill switch) | production |
   | `INTERNAL_JOB_SECRET` | a long random string (background jobs) | production only, secret |
   | `OFF_CONTACT` | contact for the Open Food Facts User-Agent | production |
   | `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | Web Push keys (push is not wired yet; see open items) | production |
   | `CLAUDE_MODEL` | optional model override | production |
   | `PUBLIC_BROWSE` | `true` (exactly) opens temporary public browsing; leave it unset or anything else for owner-only | production, optional |

   The full list with notes is in `.env.example` (names only).
5. **Deploy**: push to `main` (or click Deploy). Every Approve in the Agents page commits to
   `main`, and Netlify builds and deploys it. To roll back, open Deploys and publish an earlier
   deploy. Deploy previews that touch server code, config or `package.json` are skipped unless
   `PREVIEW_GATE_APPROVED=true` (see `scripts/preview-gate.sh`).

## Temporary public browsing (`PUBLIC_BROWSE`)

Set `PUBLIC_BROWSE` to exactly `true` in Netlify (Functions scope), then redeploy. Visitors who
aren't signed in, and signed-in accounts without the owner role, can then **look at** the Deals
list, product details, How it works and Resources. Nothing can be changed.

- They see confirmed prices only: store, price, regular price, percent off, shipping, units, cost
  per unit, membership needed, when it was checked, and the store link. They never see machine
  prices, profit or margin, Settings, Favorites, price history, alerts, Trip, possible deals
  (agent leads) or the Agents page.
- It uses its own read-only route, `/api/public/*` (GET only, 60 requests a minute per visitor).
  That route reads only products and prices, and never calls Claude, GitHub or Supabase.
- To turn it off, delete the variable (or set it to anything else) and redeploy. The app is then
  owner-only, exactly as before, and `/api/public/*` answers 404.
- Locally: `PUBLIC_BROWSE=true npm run dev`.

## Open items (working defaults until the owner decides)

See `docs/10-build-plan.md` §0 and §4, and `docs/08-owner-decisions.md`. Still open:
- **Agent deal search** (`/api/deal-search`): not built yet. Prices come from owner entries
  and confirmed leads.
- **Web Push**: not wired yet. Price-drop alerts show in the app (bell icon).
- County divisors still need a check against Florida DOR form DR-15DSS.
- Store links in Resources were not re-checked.
