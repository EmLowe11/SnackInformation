# Snack Deal Finder — research docs

Context for the team of expert agents that will build **Snack Deal Finder**,
an installable web app (PWA) on Netlify for **Royal Replenish** (vending,
Sanford and north Orlando, FL). For each snack or drink it shows sale price,
regular price, percent off, shipping or pickup, **landed cost per unit**,
**profit per item** at the machine price, store, membership needed, and a
direct product link; it keeps price history and sends price-drop alerts. An
**Agent Console** page lets the owner chat with the project's agents and
approve agent-proposed code changes that are committed to GitHub and
redeployed.

Research date: 2026-12-13.

## Index

| File | Topic |
|---|---|
| [00-official-docs-digest.md](00-official-docs-digest.md) | Key facts from the official docs: Claude API, Netlify, GitHub, retail APIs, MDN |
| [01-price-data-sources.md](01-price-data-sources.md) | Every legitimate price source (Sam's Club, Costco, BJ's, Walmart, Amazon, Kroger, Open Food Facts, Vistar …): API, requirements, cost, scraping terms, recommended mix |
| [02-deal-finder-agent.md](02-deal-finder-agent.md) | Claude web search from a Netlify Function, structured deals with link and time checked, within time limits |
| [03-true-cost-and-profit.md](03-true-cost-and-profit.md) | Formulas for landed cost per unit and profit per item, Florida vending tax divisor, worked example |
| [04-pwa-installability.md](04-pwa-installability.md) | What makes it installable on iPhone and Android; manifest; service worker; push alerts |
| [05-architecture.md](05-architecture.md) | Static site + Functions + Blobs architecture, data model, env vars, headers |
| [06-agent-console-and-security.md](06-agent-console-and-security.md) | Agent registry from `.claude/agents`, chat, propose/approve/commit flow, login, token, path allow-list, rate and spend limits |
| [07-testing-and-accessibility.md](07-testing-and-accessibility.md) | Test layers and cases; WCAG 2.2 AA checklist and tooling |
| [08-owner-decisions.md](08-owner-decisions.md) | Owner's answers (D1–D13), approved work (A14–A18) and the questions still open |
| [09-copy-strings.md](09-copy-strings.md) | Jade's approved app wording and the login screen wording, in one strings list |
| [adr/](adr/README.md) | Architecture decision records: 0001 Blobs keys, 0002 deal-search fan-out, 0003 Supabase Auth |
| [expert-roster.md](expert-roster.md) | The 16 agents that design, build, test, ship and run the app, their skills (S1–S29) and Console tools |
| [agent-brains.md](agent-brains.md) | Each agent's name, model (opus or sonnet) and why, personality, and knowledge folder |

## Decisions in brief

1. **Prices come from the owner first.** No retailer in this market offers a
   usable official price API to a new small business, and Sam's Club,
   Costco, BJ's and Walmart terms forbid automated collection. The app is
   built on owner-confirmed prices, with a Claude web-search agent that finds
   **leads with links** for the owner to verify.
2. **Amazon Creators API is out**: its license forbids price tracking and
   price alerts and requires 10 sales in 30 days. **Kroger API is out for
   now**: no Kroger stores or delivery in Central Florida since Feb 2026.
   **Open Food Facts** is in, for the product catalog (UPC, name, size, image).
3. **Agent runs that may exceed 60 s go to background functions** (15 min)
   with results in Netlify Blobs and polling; chat streams within 60 s.
4. **Structured deals**: web search + one strict `submit_deals` tool (or a
   second extraction call), never `output_config.format` in the same request
   as web search (citations conflict). The server, not the model, sets
   `checked_at`, checks every URL against the search results, and does the math.
5. **Money math in integer cents**, landed cost includes shipping/pickup
   shared by units (D8); the membership fee is shown separately (D9); profit uses the Florida
   vending divisor for the machine's county.
6. **Agent Console security**: Supabase Auth login checked on every function (token and role), only `super_admin` reaches the Agents page, chat and Approve (ADR 0003); Approve needs step-up
   auth; atomic commit via the Git Data API with a fine-grained token limited
   to this repo and Contents read/write; agents may only touch allow-listed
   paths (never `netlify/functions`, config, CI, dependencies or agent files);
   web-searching agents can't propose code; rate limits plus three layers of
   spend limits; no secrets ever in the browser.

## Before building, confirm with the owner

Answers and working defaults are tracked in [08-owner-decisions.md](08-owner-decisions.md).

- Which stores they actually use and their memberships (Sam's Club Plus? Costco?).
- Machine locations by county (Seminole vs Orange) for the tax divisor; card
  reader fee; any location commissions.
- ~~Whether to use Netlify Identity or a single-owner password login.~~ Decided: Supabase Auth (D7).
- Monthly budget for Claude API usage.
- Brand colors and icons (see the Royal Replenish brand files).
