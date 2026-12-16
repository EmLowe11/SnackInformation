# 08 — Owner decisions

This is the single record of the owner's answers to the open questions in
[README.md](README.md#before-building-confirm-with-the-owner). Agents read it
before they plan or build. The owner's answer always wins over a working
default.

## Status: answers received (2026-12-13)

The owner answered every question on 2026-12-13. D1, D2, D3, D5 and D6 are
**DECIDED**. D4 is **SUPERSEDED**: login now uses Supabase Auth (see D7).
Anything still marked `ASSUMPTION:` elsewhere must be checked against this
page and removed if this page answers it.

| # | Question | Status | Answer | Who it affects |
|---|---|---|---|---|
| D1 | Which stores and memberships | DECIDED (2026-12-13) | The owner holds a **Sam's Club** membership only for now and will add more as the business grows. Stores stay an editable list; only Sam's Club is turned on as a membership. Membership cost is shown separately, never hidden in cost per unit (see D9). | price-data-integrator, pricing-margin-analyst, app-engineer, deal-finder |
| D2 | Machine counties, for the tax divisor | DECIDED (2026-12-13) | **Both Seminole and Orange.** Each machine has a county setting. Divisors live in a settings file and are checked against the Florida DOR surtax table before launch. | pricing-margin-analyst, app-engineer |
| D3 | Card reader fee and commissions | DECIDED (2026-12-13) | **Card fee 6%** for now (editable per machine). Cashless share 100%, commission 0%, shrink 0% stay as editable per-machine settings. | pricing-margin-analyst |
| D4 | Login method | SUPERSEDED (2026-12-13) | The owner first accepted the single-password recommendation, then asked for **Supabase Auth** instead. See D7. | security-expert, agent-console-engineer, netlify-engineer, supabase-auth-engineer |
| D5 | Monthly Claude API budget | DECIDED (2026-12-13) | **$25 a month and $2 a day**, in the env vars `MONTHLY_BUDGET_USD` and `DAILY_BUDGET_USD` (never in data files), plus a Claude Console workspace limit set by the owner. Deal searches are **manual only** (no scheduled sweep). | security-expert, deal-finder, agent-console-engineer |
| D6 | Brand colors and icons | DECIDED (2026-12-13) | Crest colors **dark brown and tan**, plus a neutral, contrast at least 4.5:1. The "Convience" misspelling is never used. Placeholder icon until the owner approves a vector crest. | ui-designer-apple-liquid-glass, jade-vending-marketing, pwa-mobile-expert |
| D7 | Login and roles | DECIDED (2026-12-13) | **Supabase Auth**: email and password (sign up, log in, log out, forgot password) and Continue with Google. A `profiles` table linked to `auth.users` holds a `role` (default `user`). Row level security lets people read only their own row; nobody can change their own role. Only `super_admin` may open the Agents page, chat with agents or Approve changes. Every Netlify Function checks the Supabase access token and the role on every request. Only the project URL and publishable key are used, never the secret key. Details: [adr/0003-supabase-auth.md](adr/0003-supabase-auth.md). | supabase-auth-engineer, security-expert, agent-console-engineer, netlify-engineer, software-architect, app-engineer |
| D8 | Shipping split across a mixed order | DECIDED (2026-12-13) | **By units.** | pricing-margin-analyst |
| D9 | Membership fee in cost per unit | DECIDED (2026-12-13) | **Shown separately**, not spread into cost per unit. | pricing-margin-analyst, app-engineer |
| D10 | Margin colors | DECIDED (2026-12-13) | Target floor **40%**; shown **red under 25%**. | pricing-margin-analyst, ui-designer-apple-liquid-glass |
| D11 | Warnings | DECIDED (2026-12-13) | Morgan's 11 warnings and thresholds are accepted. | pricing-margin-analyst, app-engineer |
| D12 | Home-screen wording | DECIDED (2026-12-13) | Headline "Know your cost before you buy". Description "Real cost per unit and profit per item, with price history and a link to buy." | jade-vending-marketing |
| D13 | Profit in alerts | DECIDED (2026-12-13) | Price-drop alerts may show profit per item (Jade's profit variant), using the machine's county and card fee. | jade-vending-marketing, pwa-mobile-expert |

### Work the owner approved on 2026-12-16

- **Temporary public browsing**, behind the env var `PUBLIC_BROWSE` (exactly `"true"` = on). Visitors who aren't signed in, and signed-in users without a role, may view the Deals list, product details, How it works and Resources, read-only. Never Settings, machine prices, Favorites, price history, alerts, Trip or the Agents page, and no Claude API or GitHub call. Off (missing or any other value): owner-only, as before. Agent leads stay hidden from the public (they are not prices until confirmed). Built by the orchestrator; reviewed by security-expert and qa-engineer.

### Work the owner approved on 2026-12-13

| # | Work | Owner |
|---|---|---|
| A14 | Per-product background-task fan-out with checkpoints: ADR 0002 plus edits to docs/02, 05 and 06, then security review | software-architect, security-expert |
| A15 | One deal data format: integer cents, `unknown` fulfillment, a `source` field, cost per unit in hundredths of a cent | software-architect, deal-finder, price-data-integrator |
| A16 | Add the missing fees to the money code, with warning and break-even tests | pricing-margin-analyst |
| A17 | Vera's fixes: deny list, session hardening, production-only secrets and preview isolation, narrow CSP `img-src`, budgets only in env vars, one Open Food Facts contact env var name | security-expert, netlify-engineer |
| A18 | Save Jade's approved wording to her folder and a copy/strings doc | jade-vending-marketing |

### Models (Q19)

| # | Question | Status | Answer |
|---|---|---|---|
| Q19 | Move Miles to haiku, or keep every agent's model? | DECIDED (2026-12-13) | **Every agent keeps its current model.** No change. |

### Progress on approved work (2026-12-13)

A14 done (ADR 0002; docs 02, 05, 06). A15 done (one deal format in doc 02,
`validate-deals.mjs`, retailer-terms notes). A16 done (`money.mjs`: all fees,
break-even, warnings; 34 tests). A17 done in docs, skills and the tested path
deny list; it takes effect when the app is built. A18 done
([09-copy-strings.md](09-copy-strings.md)). Two texts were never saved and
were rebuilt, so they need a yes: D11's list of 11 warnings (doc 03) and the
exact D13 profit alert.

### Still open (from the Supabase Auth work, 2026-12-13)

Working defaults are in [adr/0003-supabase-auth.md](adr/0003-supabase-auth.md) and labeled `ASSUMPTION:`.

| # | Question | Working default and recommendation |
|---|---|---|
| Q20 | Where login tokens live | Netlify Functions hold the Supabase session in HttpOnly cookies, so page scripts can never read a token (ADR 0003 §3, option B). The other choice is supabase-js's default `localStorage`: less code, but a bad script could steal a long-lived refresh token. **Recommended: keep the cookies.** |
| Q21 | Who may run paid deal searches | `super_admin` only. **Recommended: keep.** |
| Q22 | What a plain `user` may see (registration is open) | Only a "you don't have access yet" screen; all business data and every paid action need `super_admin`. Say if staff should get a read-only role later. |
| Q23 | MFA for Approve | The `super_admin` sets up an authenticator app; Approve asks for a code within 5 minutes. **Recommended: keep.** |
| Q24 | Code from the authenticator app for everything, not only Approve | Once the `super_admin` has set up the authenticator app, every `super_admin` page and action (chat, business data, paid searches) needs a session that passed the app code (aal2), so a stolen or reused password alone opens nothing. Approve still asks for a fresh code within 5 minutes. **Recommended: yes.** |
| Q25 | Warnings list | The 11 accepted warnings were rebuilt in docs/03, plus a 12th (`free_shipping_needs_order`). Prices are stale after 14 days, and a price with no check date counts as stale. Owner to confirm. |
| Q26 | Preview builds and function code | Previews use their own empty data stores (decided by the security review, B21). Open choice: a branch that changes `netlify/functions/**` gets no preview until security review passes (working default), or a separate Netlify site just for previews (stronger, more setup). **Recommended: the working default now, a separate preview site later.** |

## How to record an answer

1. Change the row's status to **DECIDED (yyyy-mm-dd)** and replace the
   working default with the owner's answer.
2. The orchestrator tells every agent named in "Who it blocks" and makes sure
   any assumption based on the old default is removed.
3. Settings that hold the answer (stores, divisors, fees) are updated in data
   or settings files, not in code. Budgets live only in env vars (D5).

## Decisions already made

| Date | Decision |
|---|---|
| 2026-12-13 | Snack Deal Finder is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers. |
| 2026-12-13 | The agent team is the agents in [expert-roster.md](expert-roster.md), built in `.claude/agents/`, with shared skills in `.claude/skills/`. The orchestrator runs experts in parallel, and agents hand work to each other only through the orchestrator. |
| 2026-12-13 | Login uses Supabase Auth, an outside auth service. This is the one exception to "no other servers". See D7. |
