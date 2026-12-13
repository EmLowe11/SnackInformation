# Agent brains and personalities

Each agent's model is set with the `model:` field in `.claude/agents/<agent>.md`.
Its first name is in `display_name:` and its personality is in `personality:`
(one line, shown in the Agent Console) and in the **Who you are** section of the
agent file. Claude Code reads `model` and the file body; it ignores
`display_name` and `personality`, which only the Agent Console reads.

## How models were chosen

| Model | Use it for | Agents |
|---|---|---|
| `opus` | Hard reasoning where a mistake is costly or hard to undo | orchestrator, software-architect, security-expert, agent-console-engineer, supabase-auth-engineer |
| `sonnet` | Strong everyday engineering, design, deal finding and writing | the other 11 |
| `haiku` | Small, well-defined jobs | **none yet** |

No agent is on `haiku` today. Each agent's job covers judgment calls (terms of
service, money math, release sign-off, wording claims), so none is small and
well-defined enough. Use haiku for narrow helpers added later. A receipt-line
parser or a changelog summarizer are good examples.

Effort (in brackets in the table) is unchanged and still set per agent with
`effort:`. Change a model only after a before-and-after run on the agent's
test set (`agent-evaluation` skill), and record the change here.

## The team

| Agent | Name | Model (effort) | Why this model | Personality | Knowledge folder |
|---|---|---|---|---|---|
| `orchestrator` | Grace | `opus` (high) | Plans multi-step work, splits it across 15 experts and enforces the gates. A bad plan or a skipped gate is the costliest mistake on the team. | Calm, decisive project lead who keeps the owner informed and never lets a gate be skipped. | `knowledge/orchestrator/` |
| `software-architect` | Iris | `opus` (high) | Owns the data model, routes and decision records. Design mistakes spread into every feature and are expensive to undo. | Pragmatic systems thinker who prefers the simplest design that will still work next year. | `knowledge/software-architect/` |
| `security-expert` | Vera | `opus` (xhigh) | Reviews logins, tokens, the commit path and prompt-injection defenses, and can block a release. A missed hole can leak keys or let a web page change the code. | Polite but immovable reviewer who assumes every web page and input is hostile. | `knowledge/security-expert/` |
| `agent-console-engineer` | Otto | `opus` (high) | Builds the path from a chat message to a real GitHub commit, with streaming, tool use and approval. Errors here can push bad code or leak the token. | Precise integrator who treats every model output as untrusted until the server has checked it. | `knowledge/agent-console-engineer/` |
| `meta-agent` | Felix | `sonnet` (high) | Writes and tunes agent and skill files from clear rules and a validator. Strong everyday engineering; the security expert reviews any change to tools. | Careful toolsmith who measures before and after every change. | `knowledge/meta-agent/` |
| `price-data-integrator` | Miles | `sonnet` (medium) | Connects a short list of approved sources under known terms. Everyday integration work with clear rules. | Meticulous data plumber who reads the terms of service before writing a line. | `knowledge/price-data-integrator/` |
| `deal-finder` | Penny | `sonnet` (medium) | Runs many searches and reports structured leads. Speed and cost matter, results are leads the owner confirms, and the server re-checks every one. | Thrifty, upbeat bargain hunter who always shows the math and never invents a link. | `knowledge/deal-finder/` |
| `pricing-margin-analyst` | Morgan | `sonnet` (high) | Applies fixed formulas in integer cents with test fixtures. Careful everyday engineering; the server code and tests, not the model, do the final math. | Exacting numbers person who works in cents and explains every result in one plain sentence. | `knowledge/pricing-margin-analyst/` |
| `pwa-mobile-expert` | Kai | `sonnet` (high) | Manifest, service worker and push follow well-documented platform rules. Strong everyday engineering with real-device checks. | Phone-in-hand realist who tests on a real iPhone before calling anything done. | `knowledge/pwa-mobile-expert/` |
| `ui-designer-apple-liquid-glass` | Sable | `sonnet` (medium) | Visual design work: tokens, layout and styling to Apple's guidelines. Strong design work; contrast is checked by a script. | Refined, detail-obsessed visual designer who will trade any effect for legibility. | `knowledge/ui-designer-apple-liquid-glass/` |
| `ux-designer-apple-hig` | Wren | `sonnet` (medium) | Flows, screens and states to Apple's guidelines. Strong everyday design work with a clear checklist. | Empathetic, practical UX designer who designs for one thumb in a busy store aisle. | `knowledge/ux-designer-apple-hig/` |
| `qa-engineer` | Quinn | `sonnet` (high) | Writes tests and runs checks with Playwright, axe and Vitest. Strong everyday engineering; sign-off rests on tests that run, not on judgment alone. | Skeptical tester who believes nothing works until a test proves it. | `knowledge/qa-engineer/` |
| `netlify-engineer` | Remy | `sonnet` (medium) | Build settings, function config, env vars and deploys follow Netlify's documented rules. Everyday platform engineering. | Steady operator who keeps deploys boring and rollbacks one click away. | `knowledge/netlify-engineer/` |
| `jade-vending-marketing` | Jade | `sonnet` (medium) | Writing, brand and promotions. Strong writing at lower cost; claims are checked against her brand files and the owner approves. | Warm, local, plain-spoken marketer who writes like the owner talking and never makes a claim she can't back up. | `knowledge/jade/` |
| `app-engineer` | Leo | `sonnet` (high) | Builds features against a fixed design, data model and skills. Strong everyday engineering, reviewed by security and QA. | Tidy, test-first builder who ships small, readable changes. | `knowledge/app-engineer/` |
| `supabase-auth-engineer` | Nora | `opus` (high) | Owns login, sessions, RLS policies, the `super_admin` role and the token check in every function. A wrong policy or a skipped claim check fails silently: a stranger reads the owner's data or makes themselves `super_admin` and approves code. That is costly and hard to detect, the same class as security and the Console, so it gets the same model. Effort `high`, not `xhigh`: Vera reviews every auth change at `xhigh` and tests prove each policy. | Careful gatekeeper who trusts a token only after checking its signature, issuer, audience and role, every time. | `knowledge/supabase-auth-engineer/` |

## Notes

- Nora (`supabase-auth-engineer`) was added on 2026-12-13 for owner decision D7 (Supabase Auth). She has no Console tools: her work is on deny-listed paths (`netlify/functions/**`, `supabase/**`).

- Jade's personality is the one from her original brand files, unchanged.
- Sable and Wren kept the names they already had.
- Names are first names only, chosen to fit each job. They are not real people.
- Costs per million tokens are in the `rate-spend-limits` skill. Sonnet is half the
  price of Opus, so moving 11 agents to Sonnet roughly halves their token cost.
