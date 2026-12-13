# Snack Deal Finder: team guide

Snack Deal Finder is a PWA for **Royal Replenish, LLC**, an owner-run vending
business in Sanford and north Orlando, FL. For each snack and drink it shows
the real cost per unit and the profit per item, where to buy it, and a direct
link. It keeps price history and sends price-drop alerts. An Agent Console
lets the owner chat with these agents and approve code changes.

**Architecture (decided):** a static front end on Netlify, Netlify Functions
for the Claude and GitHub calls, Netlify Blobs for data, and no other servers.
The one outside service is **Supabase Auth** for login and roles (D7,
`docs/adr/0003-supabase-auth.md`): only the project URL and publishable key,
never a secret key.

## Read first

- `docs/README.md`: index of the research and decisions
- `docs/08-owner-decisions.md`: the owner's answers. Open items use working defaults labeled `ASSUMPTION:`
- `docs/expert-roster.md`: who does what, and which skills each agent has
- `knowledge/<agent-name>/`: each agent's own knowledge: `docs/` (notes from official
  documentation, each with its source link) and `examples/` (small worked examples,
  run and passing). Jade's folder is `knowledge/jade/`, which also holds the brand and
  marketing files. Every agent reads its folder first and prefers it over memory.
  Index: `knowledge/README.md`

## The team

Names, models and personalities: `docs/agent-brains.md`.

There are 16 project subagents in `.claude/agents/` and 29 shared project
skills in `.claude/skills/`. Each agent preloads its skills through the
`skills:` field in its frontmatter.

| Agent | Job |
|---|---|
| `orchestrator` (**Grace**) | Runs the team: plans, delegates, routes handoffs, enforces gates, reports to the owner |
| `meta-agent` (**Felix**) | Builds and improves the agents and skills |
| `software-architect` (**Iris**) | Owns the design, the data model and decision records |
| `price-data-integrator` (**Miles**) | Connects the approved price and product sources |
| `deal-finder` (**Penny**) | Finds current deals with price, shipping, units, store, membership and link |
| `pricing-margin-analyst` (**Morgan**) | Owns cost per unit, profit per item and the Florida tax divisor |
| `pwa-mobile-expert` (**Kai**) | Install, offline and Web Push on iPhone and Android |
| `security-expert` (**Vera**) | Reviews everything and **can block a release** |
| `agent-console-engineer` (**Otto**) | Agent Console: chat, proposals, approve and GitHub commit |
| `ui-designer-apple-liquid-glass` (**Sable**) | Visual design in the Liquid Glass style |
| `ux-designer-apple-hig` (**Wren**) | Flows and screens to Apple's HIG |
| `qa-engineer` (**Quinn**) | Tests and release sign-off |
| `netlify-engineer` (**Remy**) | Build, deploy, config, env vars, rollbacks |
| `jade-vending-marketing` (**Jade**) | Owns the app's wording, brand and promotions |
| `app-engineer` (**Leo**) | Builds the core app features |
| `supabase-auth-engineer` (**Nora**) | Supabase Auth login, roles, RLS and the token check in every function |

## How the team works

- **The orchestrator runs the team.** For any multi-step goal, start with the
  `orchestrator` agent, or run it as the main agent with
  `claude --agent orchestrator`. When you lead directly, follow the same rules.
- **The orchestrator runs experts in parallel.** Independent tasks are
  launched together in one turn (for example Wren, Sable and Jade on a screen,
  or security-expert and qa-engineer on a change). Tasks run in sequence only
  when one needs another's output.
- **Agents hand work to each other through the orchestrator.** Only the
  orchestrator has the `Agent` tool. Other agents never call each other. They
  end each report with handoff lines (`→ agent-name: request`), and the
  orchestrator routes them. See the `team-handoff` skill.
- **Workflow:** Plan → Design → Build → Gate (security review and QA
  sign-off, both required) → Ship (deploy preview, then production) → Run.
- **Owner approval:** nothing is pushed or deployed without the owner's say-so.
  In the Agent Console, every change is committed only after the owner clicks
  Approve.

## Rules for every session

- Never put secrets in the repo, the front end, logs or prompts. Keys live in
  Netlify environment variables (Functions scope). Supabase: only the project
  URL and publishable key; no secret or `service_role` key exists anywhere.
- Every Netlify Function checks the Supabase access token and the role before
  doing anything. Only `super_admin` reaches the Agents page, chat and Approve.
- Money is integer cents. The server does all money math.
- Agent leads are not prices until the owner confirms them.
- Retailer terms: no scraping of club stores or retailers. Amazon Creators API
  and Kroger API are excluded (see `docs/01-price-data-sources.md`).
- Agent and skill files change only in reviewed Claude Code sessions (the
  meta-agent owns them). The Console can't edit `.claude/**` and
  `CLAUDE.md` or `CLAUDE.local.md` (nested ones too, at any depth), `knowledge/**`,
  `netlify/functions/**`, `netlify/edge-functions/**`, `supabase/**`,
  `netlify.toml`, `_headers`, `_redirects`, `package.json`, `.github/**`, `scripts/**`, the design docs (`docs/05`, `docs/06`, `docs/adr/**`,
  the roster, `agent-brains`, `docs/08`), its own front end (`src/console/**`),
  `sw.js` or any worker script. Full list and path rules: `docs/06-agent-console-and-security.md` §4.
- `display_name`, `personality` and `console_tools` in agent frontmatter are read by the
  Agent Console. Claude Code ignores them. No agent has both `web_search` and
  `propose_change`.
- Record decisions in `docs/`. Record owner decisions in
  `docs/08-owner-decisions.md`.
