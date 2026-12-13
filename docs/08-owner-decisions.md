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

### Work the owner approved on 2026-12-13

| # | Work | Owner |
|---|---|---|
| A14 | Per-product background-task fan-out with checkpoints: ADR 0002 plus edits to docs/02, 05 and 06, then security review | software-architect, security-expert |
| A15 | One deal data format: integer cents, `unknown` fulfillment, a `source` field, cost per unit in hundredths of a cent | software-architect, deal-finder, price-data-integrator |
| A16 | Add the missing fees to the money code, with warning and break-even tests | pricing-margin-analyst |
| A17 | Vera's fixes: deny list, session hardening, production-only secrets and preview isolation, narrow CSP `img-src`, budgets only in env vars, one Open Food Facts contact env var name | security-expert, netlify-engineer |
| A18 | Save Jade's approved wording to her folder and a copy/strings doc | jade-vending-marketing |

### Still open

| # | Question |
|---|---|
| Q19 | The owner answered "yes" to "Move Miles to haiku, or keep every agent as it is? Recommended: keep." That answer is unclear, so nothing was changed. Every agent keeps its model until the owner confirms. |

## How to record an answer

1. Change the row's status to **DECIDED (yyyy-mm-dd)** and replace the
   working default with the owner's answer.
2. The orchestrator tells every agent named in "Who it blocks" and makes sure
   any assumption based on the old default is removed.
3. Settings that hold the answer (stores, divisors, fees, budgets) are
   updated in data or settings files, not in code.

## Decisions already made

| Date | Decision |
|---|---|
| 2026-12-13 | Snack Deal Finder is a PWA on Netlify: a static front end, Netlify Functions for the Claude and GitHub calls, and no other servers. |
| 2026-12-13 | The agent team is the agents in [expert-roster.md](expert-roster.md), built in `.claude/agents/`, with shared skills in `.claude/skills/`. The orchestrator runs experts in parallel, and agents hand work to each other only through the orchestrator. |
| 2026-12-13 | Login uses Supabase Auth, an outside auth service. This is the one exception to "no other servers". See D7. |
