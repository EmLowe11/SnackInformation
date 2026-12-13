# Agent knowledge folders

Each agent in `.claude/agents/` has a folder here. Every agent's file has a
**Before you answer** section: read every file in your folder first, and prefer
it over memory.

- `docs/`: reference notes taken from official documentation. Each note starts
  with its source link and the month it was fetched.
- `examples/`: two or three small worked examples. Code examples run with Node
  22 (or Python 3) and check themselves with asserts. See `RUN-EXAMPLES.md`.

| Agent | Folder | Main sources |
|---|---|---|
| orchestrator | `orchestrator/` | Claude Code subagents docs |
| meta-agent | `meta-agent/` | Claude Code subagents and skills docs |
| software-architect | `software-architect/` | Netlify Blobs, Netlify function types |
| price-data-integrator | `price-data-integrator/` | Open Food Facts API, Open Prices API, retailer terms, Claude web search tool |
| deal-finder | `deal-finder/` | Claude web search tool, retailer terms, Open Food Facts, Open Prices |
| pricing-margin-analyst | `pricing-margin-analyst/` | Florida Rules 12A-1.044 and 12A-15.011, MDN Intl.NumberFormat |
| pwa-mobile-expert | `pwa-mobile-expert/` | MDN (installable, caching), web.dev, WebKit Web Push |
| security-expert | `security-expert/` | OWASP (sessions, CSRF, LLM prompt injection), GitHub fine-grained tokens |
| agent-console-engineer | `agent-console-engineer/` | Claude API (stop reasons, streaming, strict tools), GitHub REST Git Data API |
| ui-designer-apple-liquid-glass (Sable) | `ui-designer-apple-liquid-glass/` | Apple HIG Materials and Accessibility |
| ux-designer-apple-hig (Wren) | `ux-designer-apple-hig/` | Apple HIG Tab bars and Accessibility |
| qa-engineer | `qa-engineer/` | Playwright emulation and accessibility testing, Vitest |
| netlify-engineer | `netlify-engineer/` | Netlify Functions, background and scheduled functions, env vars, headers |
| jade-vending-marketing (Jade) | `jade/` | FTC CAN-SPAM guide, plus the owner's brand files and market research |
| app-engineer | `app-engineer/` | MDN textContent and Intl.NumberFormat, Netlify Functions API |
| supabase-auth-engineer (Nora) | `supabase-auth-engineer/` | Supabase Auth (passwords, Google, redirect URLs, sessions, JWTs, signing keys, API keys, MFA), supabase-js reference, Supabase RLS and column privileges, Google OAuth web server and branding pages |

Rules: no secrets, passwords or personal data in these folders. When a source
changes, the meta-agent updates the note and its fetch date.
