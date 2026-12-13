# ADR 0004: Static vanilla front end built to `dist/`, dev-only upstream overrides, agent knowledge bundling, and the `conversations` store

- Status: **Accepted** (2026-12-13) for the v1 build ([10-build-plan.md](../10-build-plan.md) §0 and §1). Part 3's knowledge bundling is the build plan's §0 working default (owner item 1 in §4), so it is `ASSUMPTION:` until the owner confirms it
- Date: 2026-12-13
- Deciders: software-architect (Iris); to be reviewed by security-expert (Vera) in the Wave 1 review
- Changes: ADR 0001 (adds `conversations`, completes the store table), [05-architecture.md](../05-architecture.md) (layout, routes, env vars), [06-agent-console-and-security.md](../06-agent-console-and-security.md) (§1 registry and prompt, §2 history)

## Context

The build plan asks for a deploy-ready v1: deal screens, favorites, history,
alerts, best trip, an offline PWA, the Agent Console, a local run as proof,
and **no live Supabase, Claude, GitHub or Open Food Facts calls** while we
build. Four questions were open:

1. What the front end is made of, and what Netlify publishes.
2. How a local run reaches mocks without a code path that production could
   also take.
3. What an agent "knows" when the owner chats with it in the Console.
4. Where chat history lives (docs/06 §2 says "in Blobs per conversation" but
   no store was named).

The architecture is fixed: static front end on Netlify, Netlify Functions,
Netlify Blobs, Supabase Auth, and no other servers.

## Decision

### 1. Static vanilla front end, copied into `dist/`

- **Front end:** plain HTML, CSS and ES modules in `src/`. No framework, no
  bundler, no front-end npm packages. Screens render text with
  `textContent`; no inline script or style (CSP `script-src 'self'`,
  `style-src 'self'`).
- **Build:** `npm run build` → `node scripts/build.mjs`. It copies `src/**`
  and `data/**` into `dist/`, stamps `__BUILD_VERSION__` and `__PRECACHE__`
  in `dist/sw.js`, and runs `scripts/build-agents.mjs`, which writes
  `netlify/functions/_generated/agents.json` (outside `dist/`, git-ignored,
  never published). Netlify publishes `dist/`.
- **Functions:** TypeScript `.mts` entry files and `.ts` modules in
  `netlify/functions/`, bundled by Netlify. Conventions, so Netlify's
  bundler, Vitest and Node's type stripping all read the same files with no
  compile step:
  - relative imports name the real file: `import { guard } from "./_lib/auth.ts"`;
  - **erasable syntax only** (`erasableSyntaxOnly`, `verbatimModuleSyntax`
    in `tsconfig.json`): no `enum`, no `namespace`, no constructor parameter
    properties; `import type` for types;
  - `npm run typecheck` (`tsc --noEmit`) checks; nothing is emitted.
- **Dependencies:** exact versions in `package.json` (no `^`), one lockfile,
  Node ≥ 22.13. Runtime: `@netlify/functions`, `@netlify/blobs`,
  `@supabase/supabase-js`, `jose`, `@anthropic-ai/sdk`, `web-push`, `diff`.
  Dev: `typescript`, `vitest`, `@types/node`, `@playwright/test` 1.63.0
  (browsers from `/opt/pw-browsers`, never downloaded), `@axe-core/playwright`,
  `netlify-cli`, `@electric-sql/pglite`. An `overrides` entry pins
  `playwright-core` to 1.63.0 so `@axe-core/playwright` can't pull a second
  Playwright. A new dependency needs a handoff to Iris and Vera; from Wave 2
  Remy owns `package.json`.

### 2. Upstream base URLs: dev-only loopback overrides

One helper, `_lib/upstream.ts` `upstreamBase(service, context)` (owner: Remy),
returns the base URL for `supabase`, `anthropic`, `github` and `off`:

| Service | Production base | Dev override env var |
|---|---|---|
| `supabase` | `SUPABASE_URL` | `DEV_UPSTREAM_SUPABASE_URL` |
| `anthropic` | `https://api.anthropic.com` (constant in code) | `DEV_UPSTREAM_ANTHROPIC_URL` |
| `github` | `https://api.github.com` (constant in code) | `DEV_UPSTREAM_GITHUB_URL` |
| `off` | `https://world.openfoodfacts.org` (constant in code) | `DEV_UPSTREAM_OFF_URL` |

- An override is **read only in the dev context**. Outside dev it is ignored,
  so a stray variable in the Netlify UI can't redirect a production or
  preview call.
- **In dev, a set override must be a loopback `http:` or `https:` URL**
  (`localhost`, `127.0.0.1`, `[::1]`, no user or password). Anything else
  throws (503), so a mistake fails closed instead of reaching a real host.
- **Dev detection** (Remy's spike, 2026-12-13, netlify-cli 27.29.0,
  `netlify dev --offline`): the runtime gives `context.deploy.context === ""`
  there, with `CONTEXT=dev`, `NETLIFY_DEV=true` and `NETLIFY_LOCAL=true` set.
  So "dev" means the string `dev` (Remy's dev server and tests), **or** an
  empty context together with all three markers. A deployed function always
  has a non-empty context (`production`, `deploy-preview`, `branch-deploy`).
  `_lib/blobs.ts` uses the same `deployContextName()`, so the two can't disagree.
- Nora's guard and `readAuthEnv` take the Supabase base from
  `upstreamBase("supabase", context)`. They never relax the issuer, audience
  or ES256 checks for the mock (the mock signs real ES256 tokens).
- The `DEV_UPSTREAM_*` variables are never set in the Netlify UI.
  `scripts/seed-dev.mjs` follows the same rule: it writes only to a loopback
  dev server and refuses anything else.

### 3. Agent knowledge bundled into the Console system prompt (ASSUMPTION: build plan §0)

- Each agent file in `.claude/agents/` has a `knowledge: knowledge/<folder>`
  frontmatter field (Jade: `knowledge/jade`). Like `display_name`,
  `personality` and `console_tools`, it is read only by the Console; Claude
  Code ignores it.
- `scripts/build-agents.mjs` (owner: Otto) builds each agent's system prompt
  at build time, in this order:
  1. the agent file's body;
  2. each preloaded skill (`skills:` frontmatter), the text of its `SKILL.md`;
  3. the text files in the agent's knowledge folder (`.md`, `.mjs`, `.sql`,
     `.json`, sorted by path, each under a header with its path). PDF, PNG and
     other binary files are skipped.
- **Cap: 120 KB per agent prompt** (about 30,000 tokens). Knowledge files are
  added whole, in order (README, docs, examples). A file that would go over
  the cap is left out and named under "Not included" at the end of the
  prompt, so nothing is cut quietly. (Amended during the build: Nora's folder
  reached 126 KB.) If the instructions and skills alone go over, the build
  **fails** with the agent name and size.
- The result goes into `netlify/functions/_generated/agents.json`, read only
  by functions. It is never in `dist/`, never sent to the browser
  (`GET /api/agents` returns public fields only), and the secret scan checks
  it like source.
- The system block is sent with **prompt caching** on, so repeat turns read
  it from the cache ($0.20 per MTok on Opus 5.5, docs/00: about $0.006 a turn
  for a full 30,000-token prompt). The first turn of each cache window pays
  the full input price (about $0.12 at $4 per MTok, plus the cache-write
  premium, which docs/00 doesn't list).
- `knowledge/**` and `.claude/**` stay on the Console deny list (docs/06 §4),
  so a Console proposal can't edit any agent's prompt.

### 4. `conversations` store for chat history

| Store | Key | Consistency | Write rule |
|---|---|---|---|
| `conversations` | `c/{userId}/{conversationId}` | **strong** | `onlyIfNew` to create, then `onlyIfMatch` on every turn |

- One record per conversation (`Conversation` in `_lib/types.ts`): agent
  name, the Anthropic messages **kept exactly** as sent and received
  (thinking and search-result blocks included, as docs/06 §2 requires), turn
  count, `closed`, and timestamps.
- `userId` is the verified JWT `sub`; `conversationId` is made by the server.
  The client sends a conversation ID back; the function reads
  `c/{sub}/{id}`, so one user can never open another user's key.
- A turn that loses the `onlyIfMatch` race answers **409 `conflict`**; the
  page reloads the conversation. Two tabs can't interleave turns.
- 30 completed turns closes the conversation; the next message starts a new one.
- No automatic deletion (no scheduled functions, D5). ASSUMPTION: the
  history is small enough to keep. A "Clear history" control is a later item.

### Shared contract

The `_lib` module owners and exports, routes and npm scripts are in
[10-build-plan.md](../10-build-plan.md) §1. The data shapes (one deal format,
Product, Settings, Machine, Watch, Alert, DealJob/DealTask, Proposal,
Conversation, Usage, error codes) are in
`netlify/functions/_lib/types.ts`. Computed views (`DealView`, warnings,
thresholds) are defined once in `_lib/money.ts` and re-exported there.

## Consequences

- One deploy artifact, no front-end toolchain to patch, and the CSP stays
  `'self'` only. Every screen is hand-written DOM code.
- Mocks are reachable only from a dev context on loopback, so a deploy preview
  or production can't be pointed at another host by an env var.
- Each agent answers from the same knowledge it uses in Claude Code. Prompts
  are large: a cold chat turn costs about $0.12 more than a bare prompt, and
  the 120 KB cap turns a knowledge folder that grows too big into a build failure.
- Chat history costs one strong read and one conditional write per turn, and
  needs no new service.

**Trade-off accepted:** we give up framework conveniences (components, JSX,
hot reload) in exchange for a site with no front-end dependencies to audit
or update.

## Options rejected

- **A framework and bundler (React or Svelte with Vite):** dozens of
  front-end dependencies to audit and pin, a build step every Console proposal
  must survive, and nothing in these screens needs it.
- **Publish `src/` as it is:** the service worker can't get a build version
  or precache list stamped in, and `data/` sits outside the publish folder.
- **Compile functions with `tsc` to `.js`:** two copies of every function and
  one more step that can drift. Netlify bundles TypeScript itself.
- **Mocks through `NODE_ENV`, or a global `fetch` patch:** `NODE_ENV` isn't
  tied to the Netlify deploy context, and a `fetch` patch takes a code path
  production never takes (the Anthropic SDK's streaming client included).
- **An override env var honored in any context:** a preview with a stray
  variable could send the GitHub token or the Claude key to another host.
- **Ignore a non-loopback override in dev:** the developer would believe
  they were on the mock while the call went out live. Throwing is clearer.
- **Knowledge fetched from GitHub at runtime:** uses the GitHub token on every
  chat, adds latency, and can drift from the deployed build.
- **Only the agent body as the prompt:** the Console agent would ignore the
  notes and examples the team relies on.
- **Silent truncation at the cap:** the owner would talk to an agent missing
  part of its knowledge without knowing it.
- **Chat history in the browser:** the client could change earlier assistant
  turns (a prompt-injection path), and thinking blocks must come back
  unchanged.
- **One key per message (append-only):** every turn would list and read N keys,
  and the order of the content blocks must be exact. A single record with
  `onlyIfMatch` is simpler at 30 turns.
- **Eventual consistency for `conversations`:** a stale read would drop the
  last turn.
