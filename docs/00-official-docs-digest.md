# 00 — Digest of the official docs (read 2026-12-13)

Quick-reference facts for the agents that will build the app. Each topic file
has the details and links; this page collects the API facts in one place.

## Claude API (platform.claude.com)

- **One endpoint**: `POST /v1/messages`. Tools, streaming, structured output
  and web search are all features of this endpoint. Official TypeScript SDK:
  `@anthropic-ai/sdk` (`new Anthropic()` reads `ANTHROPIC_API_KEY`).
- **Current models** (pricing per million tokens, input / output):

  | Model | ID | Price |
  |---|---|---|
  | Claude Opus 5.5 (default) | `claude-opus-5-5` | $4 / $20 |
  | Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 |
  | Claude Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 (prompts ≤ 100k tokens) |
  | Claude Fable 5.2 (most capable) | `claude-fable-5-2` | $8 / $40 |

  Batch API: 50% off. Prompt-cache reads on Opus 5.5: $0.20 / MTok.
- **Opus 5.5 specifics**: thinking is always on (omit `thinking`; `disabled`
  or `budget_tokens` → 400); control depth with `output_config.effort`
  (`low` … `max`, **default `medium`** — set it explicitly); forced
  `tool_choice` `any`/`tool` → 400 (use `auto` + `strict: true` + prompt);
  no assistant prefill; check `stop_reason` (`refusal`, `max_tokens`,
  `pause_turn`, `tool_use`, `end_turn`) before reading content. Recommended:
  server-side refusal fallback (`fallbacks: "default"`, beta
  `server-side-fallback-2026-07-01`).
- **Tool use**: client tools have `name`, `description`, `input_schema`;
  `strict: true` guarantees schema-valid input. Return every `tool_result`
  for parallel calls in one user message; failed tool → `is_error: true`.
- **Web search** (server tool): `web_search_20260318`, `max_uses`,
  `allowed_domains`/`blocked_domains`, `user_location`; $10 / 1,000 searches;
  results carry `url`, `title`, `page_age`; citations always on; errors come
  back as a 200 with an error object; `pause_turn` → resend and continue.
  Org admins can disable it in the Console.
- **Web fetch** (server tool): `web_fetch_20260318`, no extra charge beyond
  tokens; only fetches URLs already in the conversation. Do not aim it at
  retailer pages whose terms forbid automated access.
- **Streaming**: `stream: true` → SSE events `message_start`,
  `content_block_start`, `content_block_delta` (`text_delta`,
  `input_json_delta`), `content_block_stop`, `message_delta`, `message_stop`;
  web search shows a pause while the search runs. SDK: `client.messages.stream(...)`
  and `.finalMessage()`.
- **Structured output**: `output_config.format` with a JSON schema
  (`client.messages.parse()` + `zodOutputFormat` / `jsonSchemaOutputFormat`
  in TypeScript); `additionalProperties: false` everywhere; no numeric or
  string-length constraints (SDK enforces them locally); max 24 optional
  params and 16 union-typed params across strict schemas; **incompatible with
  citations** (so not in the same request as web search) and with prefill.
- **Spend control**: Console spend limits per organization (tier cap) and per
  workspace (monthly limit + alerts).

## Netlify (docs.netlify.com)

- Functions: `netlify/functions/*.mts`, `export default async (req, context) => Response`,
  `export const config = { path, method, rateLimit, background, schedule, memory }`.
- Limits: sync 60 s; streaming 60 s & 20 MB; scheduled 30 s; background
  15 min (202 immediately, retries at +1 and +2 min, 256 KB payload);
  buffered payload 6 MB; memory 1024 MB default (up to 4096).
- Env vars: Functions scope, read at deploy time, not from `netlify.toml`.
- Blobs: `getStore`, `get`/`set`/`setJSON`/`list({prefix})`/`delete`;
  eventual consistency by default (≤ 60 s), strong optional; last write wins;
  conditional writes `onlyIfNew` / `onlyIfMatch`.
- Scheduled functions run only on the published deploy; cron in UTC.

## GitHub REST (docs.github.com)

- Create/update a file: `PUT /repos/{owner}/{repo}/contents/{path}` with
  `message`, base64 `content`, `sha` (required when updating), optional
  `branch`, `committer`. Fine-grained token permission: **Contents: write**
  (plus **Workflows: write** only to touch `.github/workflows`). Don't run it
  in parallel with delete; serialize.
- Atomic multi-file commits: Git database API (create tree → create commit →
  update ref).
- Get contents: full features ≤ 1 MB; 1–100 MB raw/object media types only;
  > 100 MB unsupported.

## Retail / data APIs

- **Amazon Creators API**: needs Associates membership + 10 qualifying sales
  in 30 days; license forbids price tracking/alerting, limits caching to 24 h,
  requires principal purpose of promoting Amazon. Not usable for this app.
- **Kroger Public API**: OAuth2 client credentials
  (`POST https://api.kroger.com/v1/connect/oauth2/token`), Products API
  10,000 calls/day, price/promo need `filter.locationId`. No Kroger stores or
  delivery in Central Florida since Feb 2026.
- **Open Food Facts**: v3 current (v2 deprecated); reads need no key but a
  custom User-Agent; 15 product reads/min/IP, 10 searches/min/IP; use the
  data dump for bulk; staging at `world.openfoodfacts.net` (basic auth off/off).

## PWA (MDN)

HTTPS + manifest on every page with `name`/`short_name`, 192 & 512 icons,
`start_url`, `display`, `prefer_related_applications` false/absent. iOS 16.4+
installs from Share → Add to Home Screen; Web Push on iOS only for Home
Screen apps after a user gesture.

## Research notes and gaps

- In the research environment, docs.netlify.com, developer.mozilla.org and
  docs.github.com were read through a scraping proxy because direct fetches
  were blocked; content matched the live pages as of the dates shown.
- Not read in full: Kroger Products API reference (field-level schema),
  Amazon Creators API `GetItems` offer fields (moot given the license),
  current Sam's Club terms on samsclub.com (a hosted copy was used),
  Walmart affiliate API docs (page returned 404).
