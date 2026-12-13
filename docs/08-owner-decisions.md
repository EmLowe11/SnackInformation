# 08 — Owner decisions

This is the single record of the owner's answers to the open questions in
[README.md](README.md#before-building-confirm-with-the-owner). Agents read it
before they plan or build. The owner's answer always wins over a working
default.

## Status: answers not yet received (2026-12-13)

The owner's decisions message arrived with the placeholder
`[your answers here]` and no answers. So every question below is still
**OPEN**. Each one has a **working default** so design and build can go on.
A working default is an assumption, not a decision. Agents label it
`ASSUMPTION:` in their reports. They keep it easy to change (a setting or
data file, never hard-coded), and they don't ship it to production as final
until the owner answers.

| # | Question | Status | Working default until answered | Who it blocks |
|---|---|---|---|---|
| D1 | Which stores do you buy from, and which memberships do you hold (Sam's Club Plus? Costco? BJ's?) | OPEN | Stores are an editable list seeded with Sam's Club, Costco, BJ's, Walmart, Target, Publix, Aldi and Vistar. Memberships default to "none" and the owner turns each one on in Settings. Membership cost is shown separately, never hidden in cost per unit. | price-data-integrator, pricing-margin-analyst, app-engineer |
| D2 | Machine locations by county (Seminole or Orange), for the tax divisor | OPEN | Each machine has a county setting, defaulting to Seminole. Divisors live in a settings file and are checked against the Florida DOR table before launch. 1.0686 (6.5% combined) is a placeholder only. | pricing-margin-analyst, app-engineer |
| D3 | Card reader fee, and any location commissions | OPEN | Card fee 6% (editable), 100% cashless share, 0% commission, 0% shrink. Each is a per-machine setting. | pricing-margin-analyst |
| D4 | Login: Netlify Identity, or a single owner password | OPEN | Single-owner password login (scrypt hash in `OWNER_PASSWORD_HASH`, signed HttpOnly session cookie), with step-up re-entry of the password on Approve. Behind an `auth.ts` interface, so Netlify Identity can replace it. | security-expert, agent-console-engineer, netlify-engineer |
| D5 | Monthly budget for Claude API usage | OPEN | App caps of `MONTHLY_BUDGET_USD=25` and `DAILY_BUDGET_USD=2`, plus a Claude Console workspace limit set by the owner. Deal searches are manual only (no daily sweep) until the owner confirms the budget. | security-expert, deal-finder, agent-console-engineer |
| D6 | Brand colors and icons | OPEN | From the brand files in `knowledge/jade/`: crest colors dark brown and tan, plus a neutral, with contrast of at least 4.5:1. The "Convience" misspelling in the crest is never used. Placeholder icon until the owner approves a vector crest. Owned by Jade and Sable. | ui-designer-apple-liquid-glass, jade-vending-marketing, pwa-mobile-expert |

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
| 2026-12-13 | The agent team is the 15 agents in [expert-roster.md](expert-roster.md), built in `.claude/agents/`, with shared skills in `.claude/skills/`. The orchestrator runs experts in parallel, and agents hand work to each other only through the orchestrator. |
