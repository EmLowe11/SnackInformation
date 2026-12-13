# Expert roster — Snack Deal Finder

**Decision (fixed):** Snack Deal Finder is a PWA on Netlify. It has a static
front end, and Netlify Functions make the Claude and GitHub calls. There are
no other servers. Login and roles use Supabase Auth, the one outside service
(D7, [adr/0003-supabase-auth.md](adr/0003-supabase-auth.md)). Data lives in Netlify Blobs (see
[05-architecture.md](05-architecture.md)).

This roster lists the agents (experts) needed to design, build, test and
deploy the app and to run its Agent Console. Each agent becomes a file in
`.claude/agents/` (the format is in
[06-agent-console-and-security.md](06-agent-console-and-security.md)).

## 1. Roster

| # | Agent (file name) | Persona | One-line job |
|---|---|---|---|
| 1 | `orchestrator` | — | Runs the team: turns the owner's goals into a plan, assigns work to the right agent, sets the order of work and the review gates, and reports progress and decisions back to the owner. |
| 2 | `meta-agent` | — | Builds and improves the agents themselves: writes and revises each `.claude/agents/*.md` file (prompt, model, effort, tools, personality), and measures agents against small test sets. |
| 3 | `software-architect` | — | Owns the technical design and keeps it consistent: data model, API routes, function types, module boundaries and the decisions recorded in `docs/`. |
| 4 | `price-data-integrator` | — | Connects the price sources chosen in `docs/01` (owner and receipt entry, Open Food Facts catalog, deal-finder leads, Vistar and club data you enter) to the app, within each source's terms. |
| 5 | `deal-finder` | — | Searches the web for current snack and drink deals and returns structured leads: price, shipping, units, store, membership and link, plus the time checked. |
| 6 | `pricing-margin-analyst` | — | Owns the money math: landed cost per unit, profit per item at the machine price, the Florida vending tax divisor, and which store is really cheapest. |
| 7 | `pwa-mobile-expert` | — | Makes the app installable and reliable on iPhone and Android: manifest, icons, service worker, offline behavior and Web Push price alerts. |
| 8 | `security-expert` | — | Reviews and hardens everything: login, sessions, secrets, the GitHub token, the path allow-list, prompt-injection defenses, and rate and spend limits. Has veto power on security issues. |
| 9 | `agent-console-engineer` | — | Builds the Agent Console: the agent registry from `.claude/agents`, streaming chat through the Claude API, and the propose → diff → approve → GitHub commit flow in Netlify Functions. |
| 10 | `ui-designer-apple-liquid-glass` | **Sable** | Designs the visual interface in an Apple Liquid Glass style: layout, materials, color, type, icons and motion, kept legible and accessible on small screens. |
| 11 | `ux-designer-apple-hig` | **Wren** | Designs the user experience to Apple's Human Interface Guidelines: flows, information architecture, navigation, forms and one-handed use while in a store. |
| 12 | `qa-engineer` | — | Proves it works: test plans, unit, API and end-to-end tests, accessibility checks, testing on real phones, and release sign-off. |
| 13 | `netlify-engineer` | — | Runs the platform: build and deploy settings, Functions configuration and limits, Blobs, scheduled and background jobs, environment variables, headers, deploy previews and rollbacks. |
| 14 | `jade-vending-marketing` (existing) | **Jade** | Marketing and promotions lead for Royal Replenish, LLC. Owns the app's wording, brand and promotions: every label, message, alert text and on-machine promo idea. |
| 15 | `app-engineer` *(added)* | — | Builds the core app features: product catalog, price entry, price history, deal lists, the comparison and profit screens, and the alert logic, in the static front end and its Functions. |
| 16 | `supabase-auth-engineer` *(added 2026-12-13)* | **Nora** | Owns Supabase Auth: email and password and Google sign-in, sessions, the `profiles` table and its RLS, the `super_admin` role, and the token and role check in every Netlify Function. |

### Why Nora was added (2026-12-13)

- The owner chose **Supabase Auth** with roles (D7). Login, RLS policies and
  the per-function token check are a specialty where a quiet mistake hands a
  stranger the owner's data or the Approve button. The security expert
  reviews but doesn't build; the app and Console engineers build features,
  not auth. One owner for auth keeps it consistent and tested.

### Why one agent was added, and no others

- **`app-engineer` is needed.** Without it, no one builds the main app. The
  required roles design it (architect, Sable, Wren), feed it data
  (price-data-integrator), do its math (pricing analyst), make it installable
  (PWA expert), deploy it (Netlify engineer) or build the Console
  (agent-console engineer). Someone still has to write the catalog, price
  entry, history and alert features. This one engineer does that.
- **Not added, because another role already covers it:**
  - Accessibility specialist: covered by Wren and Sable (design) and QA (testing).
  - DevOps or release manager: covered by the Netlify engineer and QA.
  - Backend or database engineer: there are no servers, and the Blobs data model belongs to the architect and app-engineer.
  - Technical writer: the architect and the orchestrator keep `docs/`, and Jade writes all user-facing text.
  - Legal or terms reviewer: retailer terms are covered by the price-data-integrator, and security review by the security-expert. Real legal questions go to a person.
  - Data scientist: the pricing analyst covers the math, and the deal-finder covers search quality.

## 2. Skills and which agents share them

Each skill below should be written once (for example as a skill file or a
shared section in `docs/`) and given to every agent listed. ★ marks the
agent that **owns** the skill and keeps it up to date.

| # | Skill | What it covers | Agents that need it |
|---|---|---|---|
| S1 | Royal Replenish business context | Vending business in Sanford and north Orlando, FL; machines by county; stores and memberships used; products; owner's goals | orchestrator★, meta-agent, deal-finder, pricing-margin-analyst, price-data-integrator, jade-vending-marketing, ux-designer-apple-hig |
| S2 | Project orchestration | Breaking work into tasks, assigning work, handoffs, review gates (design → security → QA → deploy), status reports | orchestrator★, software-architect, meta-agent |
| S3 | Agent authoring | `.claude/agents` file format, frontmatter (`name`, `description`, `model`, `effort`, `personality`, `console_tools`), prompt writing, model choice and cost | meta-agent★, orchestrator, agent-console-engineer |
| S4 | Agent evaluation | Small test sets, scoring agent output, comparing changes to prompts, models and effort | meta-agent★, qa-engineer, deal-finder |
| S5 | Architecture and decision records | Data model, API routes, module boundaries, recording decisions in `docs/` | software-architect★, orchestrator, app-engineer, netlify-engineer |
| S6 | Claude API | Messages API, models and pricing, effort, tool use and strict tools, `stop_reason` handling (`pause_turn`, `refusal`), streaming, structured output and its conflict with citations | agent-console-engineer★, deal-finder, meta-agent, software-architect, security-expert (spend), price-data-integrator |
| S7 | Claude web search | `web_search` tool, `max_uses`, domain filters, `user_location`, results and `page_age`, error objects, $10 per 1,000 searches | deal-finder★, agent-console-engineer, price-data-integrator |
| S8 | Structured data and validation | JSON Schema for deals and proposals, strict tools, server-side validation, checking links against search results | software-architect★, deal-finder, agent-console-engineer, price-data-integrator, app-engineer |
| S9 | Price sources and their terms | Open Food Facts API (User-Agent, rate limits), Open Prices, Kroger and Amazon license limits, club store and Walmart terms, Vistar ordering | price-data-integrator★, deal-finder, security-expert, software-architect |
| S10 | Web research and source checking | Finding retailer product pages, judging how fresh a page is, flagging uncertain data as a "lead" | deal-finder★, price-data-integrator, pricing-margin-analyst, jade-vending-marketing |
| S11 | Money math and Florida vending tax | Integer cents, landed cost per unit, allocating shipping and pickup, membership spread over units, profit per item, county divisors | pricing-margin-analyst★, app-engineer, qa-engineer, price-data-integrator |
| S12 | Netlify Functions | v2 handler, `config` (path, method, `rateLimit`, background, schedule), 60 s / 30 s / 15 min limits, streaming, `waitUntil` | netlify-engineer★, agent-console-engineer, app-engineer, software-architect, security-expert, price-data-integrator |
| S13 | Netlify Blobs | Stores and keys, append-only history, strong vs eventual consistency, conditional writes | software-architect★, app-engineer, netlify-engineer, agent-console-engineer, price-data-integrator |
| S14 | Netlify build and deploy | Build settings, environment-variable scopes, deploy previews, rollbacks, `_headers` and CSP, scheduled jobs on published deploys | netlify-engineer★, qa-engineer, security-expert, orchestrator |
| S15 | GitHub REST API | Fine-grained token (this repo only, Contents read/write), Git Data API atomic commits, base-SHA checks, deploy on push | agent-console-engineer★, security-expert, netlify-engineer |
| S16 | Front-end engineering | Semantic HTML, CSS, TypeScript, small dependency footprint, rendering model output as text only | app-engineer★, pwa-mobile-expert, agent-console-engineer, ui-designer-apple-liquid-glass (build quality) |
| S17 | PWA and mobile | Manifest, 192 and 512 px icons, service worker caching, install on iOS (Share → Add to Home Screen) and Android, Web Push rules on iOS | pwa-mobile-expert★, app-engineer, ux-designer-apple-hig, qa-engineer, netlify-engineer |
| S18 | Apple HIG and UX design | Flows, navigation, forms, one-handed and in-store use, feedback and empty states | ux-designer-apple-hig★, ui-designer-apple-liquid-glass, pwa-mobile-expert, jade-vending-marketing |
| S19 | Liquid Glass visual design | Materials and translucency, depth, typography, color, motion; keeping text readable over glass | ui-designer-apple-liquid-glass★, ux-designer-apple-hig, jade-vending-marketing (brand fit) |
| S20 | Accessibility (WCAG 2.2 AA) | Contrast, target size, labels, live regions, focus, reduced motion, VoiceOver and TalkBack | ux-designer-apple-hig★, ui-designer-apple-liquid-glass, qa-engineer, app-engineer, pwa-mobile-expert, agent-console-engineer, jade-vending-marketing (plain language) |
| S21 | Brand voice and UX writing | Royal Replenish voice, button and alert wording, error messages, promotions copy | jade-vending-marketing★, ux-designer-apple-hig, ui-designer-apple-liquid-glass |
| S22 | Promotions and merchandising | Which items to push, launch deals, on-machine promotions based on margin data | jade-vending-marketing★, pricing-margin-analyst |
| S23 | App security | Login and sessions, CSRF, CSP, keeping secrets out of the browser, environment variables | security-expert★, agent-console-engineer, netlify-engineer, app-engineer, software-architect |
| S24 | Agent safety | Prompt-injection defense, separating `web_search` from `propose_change`, path allow-list, human approval of every commit | security-expert★, agent-console-engineer, meta-agent, orchestrator |
| S25 | Rate and spend limits | Netlify `rateLimit`, daily quotas, budget ledger from `usage`, Claude Console workspace spend limit, kill switch | security-expert★, agent-console-engineer, netlify-engineer, orchestrator, deal-finder (stays within `max_uses`) |
| S26 | Testing | Vitest unit tests, function tests, recorded Claude responses, Playwright end-to-end tests, axe, real-device checks | qa-engineer★, app-engineer, agent-console-engineer, pwa-mobile-expert, pricing-margin-analyst (test cases) |
| S27 | Team handoff *(added with the agent files)* | Report shape, `→ agent: request` handoff lines, routing everything through the orchestrator | orchestrator★, **all 16 agents** |
| S28 | Supabase Auth *(added 2026-12-13)* | Email and password and Google sign-in with PKCE through Functions, HttpOnly cookie sessions, the token check in every function, publishable key only, redirect allow list, MFA step-up | supabase-auth-engineer★, security-expert, software-architect, agent-console-engineer, netlify-engineer, app-engineer, qa-engineer |
| S29 | Supabase RLS and roles *(added 2026-12-13)* | `profiles` table, role check, sign-up trigger, select-own-row policy, column privileges and role guard, granting `super_admin` in SQL | supabase-auth-engineer★, security-expert, software-architect, app-engineer, qa-engineer |

### Skills per agent (the same data, read the other way)

| Agent | Skills |
|---|---|
| orchestrator | S1★, S2★, S3, S5, S14, S24, S25, S27★ |
| meta-agent | S1, S2, S3★, S4★, S6, S24, S27 |
| software-architect | S2, S5★, S6, S8★, S9, S12, S13★, S23, S27, S28, S29 |
| price-data-integrator | S1, S6, S7, S8, S9★, S10, S11, S12, S13, S27 |
| deal-finder | S1, S4, S6, S7★, S8, S9, S10★, S25, S27 |
| pricing-margin-analyst | S1, S10, S11★, S22, S26, S27 |
| pwa-mobile-expert | S16, S17★, S18, S20, S26, S27 |
| security-expert | S6, S9, S12, S14, S15, S23★, S24★, S25★, S27, S28, S29 |
| agent-console-engineer | S3, S6★, S7, S8, S12, S13, S15★, S16, S20, S23, S24, S25, S26, S27, S28 |
| ui-designer-apple-liquid-glass (Sable) | S16, S18, S19★, S20, S21, S27 |
| ux-designer-apple-hig (Wren) | S1, S17, S18★, S19, S20★, S21, S27 |
| qa-engineer | S4, S11, S14, S17, S20, S26★, S27, S28, S29 |
| netlify-engineer | S5, S12★, S13, S14★, S15, S17, S23, S25, S27, S28 |
| jade-vending-marketing (Jade) | S1, S10, S18, S19, S20, S21★, S22★, S27 |
| app-engineer | S5, S8, S11, S12, S13, S16★, S17, S20, S23, S26, S27, S28, S29 |
| supabase-auth-engineer (Nora) | S5, S12, S14, S16, S23, S25, S26, S27, S28★, S29★ |

### Skill files

Each skill is a project skill at `.claude/skills/<name>/SKILL.md` and is preloaded into its agents through the `skills:` field of `.claude/agents/<agent>.md`.

| # | Skill directory | | # | Skill directory |
|---|---|---|---|---|
| S1 | `royal-replenish-context` | | S2 | `project-orchestration` |
| S3 | `agent-authoring` | | S4 | `agent-evaluation` |
| S5 | `architecture-decisions` | | S6 | `claude-api-integration` |
| S7 | `claude-web-search` | | S8 | `structured-data-validation` |
| S9 | `price-sources-and-terms` | | S10 | `web-research-verification` |
| S11 | `money-math-florida-tax` | | S12 | `netlify-functions` |
| S13 | `netlify-blobs` | | S14 | `netlify-build-deploy` |
| S15 | `github-commits-api` | | S16 | `front-end-engineering` |
| S17 | `pwa-mobile` | | S18 | `apple-hig-ux` |
| S19 | `liquid-glass-visual` | | S20 | `accessibility-wcag` |
| S21 | `brand-voice-ux-writing` | | S22 | `promotions-merchandising` |
| S23 | `app-security` | | S24 | `agent-safety` |
| S25 | `rate-spend-limits` | | S26 | `testing` |
| S27 | `team-handoff` | | S28 | `supabase-auth` |
| S29 | `supabase-rls-roles` | | | |

## 3. Agents inside the deployed Agent Console

All 16 agents appear in the Console list, but only a `super_admin` can open it (D7). To keep the security model in
doc 06, each agent gets **at most one** Console tool. The meta-agent only
changes agent files during development in Claude Code. The Console
allow-list denies `.claude/**`, so no agent can edit agent files from inside
the running app.

| Console tool | Agents | Why |
|---|---|---|
| `web_search` only | deal-finder, price-data-integrator, jade-vending-marketing | They need live web information. Web pages can carry planted instructions, so these agents can never propose code |
| `propose_change` only (allow-listed paths) | app-engineer, pwa-mobile-expert, agent-console-engineer*, ui-designer-apple-liquid-glass, ux-designer-apple-hig, netlify-engineer*, software-architect (docs), pricing-margin-analyst (data and formula docs) | They change front-end files, data files or docs. Each change needs the owner's Approve |
| Chat only | orchestrator, meta-agent, security-expert, qa-engineer, supabase-auth-engineer | Planning, agent design, review, test planning and auth advice. They advise and don't write. Nora's real work (`netlify/functions/**`, `supabase/**`) is deny-listed |

\* Their real work (`netlify/functions/**`, `netlify.toml`, `_headers`) is
on the Console deny list. They make those changes in development sessions
with normal code review, never through the Console.

## 4. How the team works together

1. **Plan:** the orchestrator breaks the goal into tasks, and the architect
   confirms the design and records decisions in `docs/`.
2. **Design:** Wren sets the flows, Sable sets the look, and Jade writes the
   words.
3. **Build:** the app-engineer, the PWA expert, the agent-console
   engineer and the Supabase Auth engineer write the code. The price-data integrator wires up the sources,
   the pricing analyst supplies the formulas and test cases, and the
   deal-finder is tuned by the meta-agent.
4. **Gate:** the security-expert reviews (and can block), and the QA
   engineer runs the tests and checks on real phones.
5. **Ship:** the Netlify engineer deploys through a deploy preview, then to
   production, and keeps the rollback ready.
6. **Run:** in the Agent Console, the owner chats, approves proposals, and
   watches spend. The orchestrator reports and the meta-agent improves the
   agents.
