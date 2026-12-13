# 06 — Agent Console: design and security

The Agent Console is a page inside the deployed app that:

1. lists every agent defined in `.claude/agents/` with its **name, model and personality**;
2. lets the owner **chat** with any agent (Claude API called only from a Netlify Function; key in an environment variable);
3. lets an agent **propose code changes** that are committed to GitHub **only after the owner clicks Approve**; the commit triggers a Netlify redeploy.

Because (3) lets an AI write to the repository that *is* the production app,
this page is the most security-sensitive part of the project.

## 1. Agent registry from `.claude/agents`

Claude Code subagent files are Markdown with YAML frontmatter; the body is
the agent's system prompt. Only `name` and `description` are required.
Relevant fields: `name`, `description`, `model` (`sonnet`, `opus`, `haiku`,
`fable`, a full model ID such as `claude-opus-5-5`, or `inherit`), `tools`,
`effort`, `color`. **Claude Code ignores frontmatter fields it does not
recognize**, so we can add our own console fields without breaking Claude Code:

```markdown
---
name: deal-scout
description: Finds current snack and drink deals near Sanford, FL and reports them with links.
model: opus
effort: medium
personality: Thrifty, upbeat bargain hunter who always shows the math.
console_tools: [web_search]          # console-only; allowed: web_search, propose_change
---
You are Deal Scout for Royal Replenish ...
```

- **Build step** (`scripts/build-agents.mjs`, run in the Netlify build): read
  `.claude/agents/**/*.md`, parse frontmatter, write
  `netlify/functions/_generated/agents.json`. Agents change only through
  commits, and every commit redeploys, so build-time generation is always in
  sync and needs no GitHub call at runtime.
- **Model mapping** (console only; Claude Code keeps its own behavior):
  `opus` → `claude-opus-5-5`, `sonnet` → `claude-sonnet-5-5`, `haiku` →
  `claude-haiku-5-5`, `fable` → `claude-fable-5-2`, `inherit`/missing → app
  default `claude-opus-5-5`; a full ID passes only if it is on an allow-list.
- **Personality**: the `personality` field if present, otherwise the
  `description`.
- Claude Code `tools` (Read, Bash, …) do not exist in the web console. The
  console gives an agent only what `console_tools` grants, from a fixed set:
  `web_search` (server tool) and `propose_change` (client tool, below).
  **No agent gets both** (see prompt injection, §6).
- `GET /api/agents` returns public fields only (name, description, model,
  personality, tools). The system prompt stays server-side.

## 2. Chat

- `POST /api/agents/:name/chat` — streaming function (60 s limit). Stream
  text deltas to the page as server-sent events.
- Request settings: `max_tokens` 8000, explicit `output_config.effort`
  (from frontmatter, default `medium`), server-side refusal fallback, check
  `stop_reason`. If a turn returns `pause_turn` (web search), resume up to N
  times within the time budget, else end with "continue?" for the owner.
- Conversation history is stored **server-side** in Blobs per conversation
  and appended unchanged each turn (current models require earlier assistant
  content, including thinking and search-result blocks, to be sent back
  exactly). Cap conversation length (e.g. 30 turns) and start a new one
  after that, to bound cost.
- Long work (code proposals, multi-store searches) runs in a **background
  function** (15 min) with status polling, not in the 60 s chat stream.

## 3. Proposing and approving code changes

### The `propose_change` tool (client tool, `strict: true`)

```json
{
  "name": "propose_change",
  "description": "Propose file changes for the owner to review. Nothing is committed until the owner approves.",
  "strict": true,
  "input_schema": {
    "type": "object", "additionalProperties": false,
    "required": ["title", "summary", "files"],
    "properties": {
      "title":   { "type": "string" },
      "summary": { "type": "string" },
      "files": { "type": "array", "items": {
        "type": "object", "additionalProperties": false,
        "required": ["path", "action", "content"],
        "properties": {
          "path":    { "type": "string" },
          "action":  { "type": "string", "enum": ["create", "update", "delete"] },
          "content": { "type": "string" }
        } } }
    }
  }
}
```

When Claude calls it, the function **does not commit**. It validates (§4),
stores a proposal in Blobs (`proposals/{id}`: files, base commit SHA, agent,
created time, status `pending`, expiry 24 h), returns a `tool_result` like
"Proposal #id saved for owner review", and the UI shows the proposal with a
**diff against the base commit**.

### Approve flow (`POST /api/proposals/:id/approve`)

1. Authenticated owner session **plus step-up**: re-enter password (or a
   fresh login within 5 minutes). CSRF: `SameSite=Strict` cookie **and**
   check the `Origin` header equals the site URL.
2. Load proposal with strong consistency; must be `pending` and unexpired.
   Mark `approving` with a conditional write (`onlyIfMatch`) so a double
   click cannot commit twice.
3. **Re-validate** every path and size (never trust the stored copy blindly).
4. Read `refs/heads/main`. If it moved since the proposal's base SHA and any
   proposed file changed upstream → mark `stale`, ask the agent to redo.
5. Commit **all files atomically** with the Git Data API: create a tree
   (`base_tree` = current commit's tree; entries with `content`, or
   `sha: null` to delete) → create commit (message includes proposal id,
   agent name, "approved by owner") → update the ref (`force: false`).
   (The Contents API `PUT /repos/{owner}/{repo}/contents/{path}` is fine for
   single files: needs `message`, base64 `content`, and the file's blob `sha`
   when updating; calls to it and to delete must be serial, never parallel.)
6. Netlify's continuous deployment builds and deploys the new commit.
   Store the commit SHA on the proposal and link to the deploy.

Safer variant (recommended once working): commit to a branch
`agent/{proposalId}` first → Netlify creates a **Deploy Preview** → owner
tests the preview → "Approve & merge" fast-forwards `main`. This needs the
same Contents permission, plus Pull requests permission if you merge through
a PR.

## 4. Path allow-list and content checks

Default policy (store in code, not in an editable file the agents can change):

| Allowed (agents may change) | Denied (always) |
|---|---|
| `public/**` or `src/**` front-end files (`.html`, `.css`, `.js`, `.ts`, `.json` data, `.svg`, `.md`) | `netlify/functions/**` (the security boundary itself) |
| `docs/**` | `netlify.toml`, `_headers`, `_redirects` (CSP, routing, function config) |
| product seed data, e.g. `data/*.json` | `package.json`, lockfiles (supply-chain risk) |
| | `.github/**` (workflows), `.claude/**` (agents editing agents), `scripts/**` (build-time code) |
| | `.env*`, any file matching `*secret*`, `*.pem`, `*.key` |

Validation rules: normalize the path (POSIX, no leading `/`, no `\`, no `..`
segment, no `//`, no NUL, NFC Unicode); match against the allow-list **after**
normalization; deny wins over allow; reject symlink/submodule modes; ≤ 10
files and ≤ 200 KB per file; UTF-8 text only; reject content containing
secret-looking strings (`sk-ant-`, `github_pat_`, `ghp_`, `-----BEGIN`).
A human reads every diff anyway; these checks stop the dangerous classes
before the human ever sees them.

## 5. The GitHub token

Fine-grained personal access token (GitHub settings → Developer settings):

- **Repository access: Only select repositories → this one repository.**
- **Permissions: Contents → Read and write.** (Metadata read-only is
  included automatically.) Add nothing else: **no Workflows** permission
  (without it the token cannot modify `.github/workflows`), no Administration,
  Actions, Secrets, or Pull requests unless you adopt the PR variant.
- **Expiration**: set one (e.g. 90 days) and rotate; revoke immediately if
  leaked.
- Stored only as `GITHUB_TOKEN` in Netlify environment variables, Functions
  scope. Used only inside the approve function.
- Upgrade path: a GitHub App installed on this one repo issues short-lived
  installation tokens and is easier to audit.

## 6. Threats and controls

| Threat | Control |
|---|---|
| Stranger uses the console or burns API credit | Login required on every `/api/*` function (checked server-side, never just hidden in UI); invite-only accounts; rate limits; spend caps |
| Stolen session cookie | `HttpOnly; Secure; SameSite=Strict`; short TTL (12 h); step-up for Approve; logout invalidates the server-side session |
| CSRF on Approve | `SameSite=Strict` + `Origin` check + per-proposal nonce |
| **Prompt injection from web pages** (a search result tells the agent to add a backdoor) | Agents with `web_search` never get `propose_change`; proposals can only touch allow-listed paths; owner reviews full diff; functions directory is denied |
| Agent writes malicious front-end JS (e.g. exfiltrates cookies) | Session cookie is HttpOnly; strict CSP with `connect-src 'self'`; diff review; Deploy Preview variant |
| Secrets leaking to the browser | Keys only in Functions-scoped env vars; no secret uses a public build prefix; functions never echo env vars or upstream error bodies containing headers; secret-pattern check on proposals |
| Model output rendered as HTML (XSS) | Render as text; if Markdown is needed, sanitize with an allow-list sanitizer |
| Double commit / race | Conditional writes on proposal status; ref update with `force: false` |
| Runaway cost | Layered spend limits (§7) |
| Token over-privilege | One repo, Contents only, expiry, no Workflows |

## 7. Rate limits and spend limits

**Rate limits**
- Netlify code-based rate limiting in each function's `config.rateLimit`
  (`windowSize` seconds, `windowLimit` requests, `aggregateBy: ["ip", "domain"]`),
  e.g. login 5/60 s, chat 20/60 s, deal search 5/60 s, approve 5/60 s.
- Per-user daily quotas kept in Blobs (`usage/day/...`): messages, deal
  searches, proposals.

**Spend limits (three layers)**
1. **Claude Console**: create a dedicated workspace for this app, issue the
   API key from it, and set the workspace **monthly spend limit** and alert
   thresholds. Organization spend caps also exist per usage tier.
2. **App budget ledger**: before each call, estimate worst-case cost
   (input estimate + `max_tokens` × output price + `max_uses` × $0.01 per
   search) and refuse if the remaining daily/monthly budget is smaller; after
   each call, record actual `usage.input_tokens`, `output_tokens`,
   cache tokens and `server_tool_use.web_search_requests` priced from a
   table in code (Opus 5.5: $4 in / $20 out per MTok; Sonnet 5.5: $2 / $10;
   Haiku 5.5: $0.10 / $0.50 under 100k-token prompts; web search $10 / 1,000).
3. **Per-request caps**: `max_tokens`, `max_uses`, explicit `effort`,
   conversation turn cap, and a kill switch env var `AGENTS_ENABLED=false`.

## 8. Login options

| Option | Pros | Cons |
|---|---|---|
| **Netlify Identity** with `@netlify/identity` (still supported after Netlify's Feb 2026 reversal of its deprecation); invite-only; owner has role `admin`; functions verify the user server-side | Password reset, hosted user store, works in functions | One more Netlify feature to learn; confirm current plan limits |
| **Own single-owner login**: password hash (scrypt/argon2) in env var, signed session id in an HttpOnly cookie, sessions in Blobs | No third party; simplest for one user | You own reset/lockout logic |
| Netlify site protection (password / team login) as an *extra outer wall* | Blocks the whole site before it loads; for team login, Netlify verifies the user and provides `context.user` to functions | Plan-dependent; can complicate PWA install / push flows — test on a phone |

Recommendation: Netlify Identity invite-only (or the single-owner login),
every function checks the session, and Approve always requires step-up.

## Sources

- Claude Code subagents (file format, frontmatter fields, unknown fields ignored, model values): https://code.claude.com/docs/en/sub-agents
- Claude tool use / strict tool use: https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview and https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use
- Claude streaming: https://platform.claude.com/docs/en/build-with-claude/streaming
- Claude pricing: https://platform.claude.com/docs/en/about-claude/pricing
- Claude spend limits (Console workspaces, org caps): https://platform.claude.com/docs/en/api/rate-limits and https://platform.claude.com/docs/en/manage-claude/workspaces
- GitHub REST: repository contents (create/update file, fine-grained permission "Contents: write", Workflows permission for `.github/workflows`, serial use): https://docs.github.com/en/rest/repos/contents
- GitHub REST: Git database (trees, commits, refs) for atomic multi-file commits: https://docs.github.com/en/rest/git
- GitHub fine-grained personal access tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- Netlify Functions API (`rateLimit`, `context.user`): https://docs.netlify.com/build/functions/api/
- Netlify environment variables in functions: https://docs.netlify.com/build/functions/environment-variables/
- Netlify Identity status (Feb 2026): https://answers.netlify.com/t/netlify-identity-is-staying-feb-2026-reversal-what-changed-whos-affected-and-how-to-proceed/162733
- Netlify Blobs (conditional writes, consistency): https://docs.netlify.com/build/data-and-storage/netlify-blobs/
