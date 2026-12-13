# Claude API: web search tool

Source: https://platform.claude.com/docs/en/agents-and-tools/tool-use/web-search-tool (fetched 2026-12)
Related: https://platform.claude.com/docs/en/agents-and-tools/tool-use/server-tools

## Versions

| Tool type | What it adds |
|---|---|
| `web_search_20250305` | Basic web search |
| `web_search_20260209` | Dynamic filtering: Claude writes and runs code that filters results before they reach the context window |
| `web_search_20260318` | `response_inclusion` control for agentic workflows |

## Direct calls vs dynamic filtering

- On `web_search_20260209` and later, `allowed_callers` defaults to
  `["code_execution_20260120"]`, so search runs from code execution
  (dynamic filtering).
- To call search directly, set `allowed_callers: ["direct"]`. Models that don't
  support programmatic tool calling require this; without it the API returns a
  400 that tells you to set it.
- `web_search_20260209` and later are not eligible for Legacy ZDR, EFS ZDR or
  HIPAA readiness by default. See the server tools page for how
  `allowed_callers` affects ZDR.
- **Our default:** `web_search_20260318` with `allowed_callers: ["direct"]`,
  so results are simple to validate and each search is one billable call we can
  count. Revisit if results are too noisy.

## Parameters (on the tool object)

- `max_uses`: limit on searches in a single turn. Single-fact queries usually
  use 1–3 searches; comparisons can use 10 or more. **Failed searches count.**
  Going over in a direct call gives a `max_uses_exceeded` error result. A turn
  can span several requests (after `pause_turn`, or when the last message is
  only `tool_result` blocks); earlier searches in the turn count.
- `allowed_domains` **or** `blocked_domains`, never both (both = HTTP 400).
  Bare domains with optional path, no scheme: `example.com`,
  `example.com/blog`.
- `user_location`: `type: "approximate"` plus at least one of `city`,
  `region`, `country` (ISO 3166-1 alpha-2), `timezone` (IANA ID).
  For us: `{"type":"approximate","city":"Sanford","region":"Florida","country":"US","timezone":"America/New_York"}`.

## Response

- `server_tool_use` block (the query), then `web_search_tool_result` with
  results. Each result has `url`, `title`, `page_age` (when the site was last
  updated) and `encrypted_content`.
- To continue a conversation, send the assistant content blocks back
  **exactly** as received, including `encrypted_content` and the citations'
  `encrypted_index`.
- Citations are always on. Each `web_search_result_location` has `url`,
  `title`, `encrypted_index` and `cited_text` (up to 150 characters). These
  citation fields don't count toward tokens.
- **When you show API output to end users, include citations to the original
  source.** In our app every deal card links its source URL.
- `usage.server_tool_use.web_search_requests` counts searches. Use it for the
  spend ledger.

## Errors

Errors come back with HTTP **200** as a `web_search_tool_result` whose content
is `web_search_tool_result_error` with an `error_code`:
`too_many_requests`, `invalid_tool_input`, `max_uses_exceeded`,
`query_too_long`, `request_too_large`, `unavailable`.
An empty content list means no results (not an error).

## pause_turn

The server runs its own loop (default limit 10 iterations). If it stops with
`stop_reason: "pause_turn"`, send the assistant content back unchanged, with
the same tools and no new user message, to continue.

## Cost

$10 per 1,000 searches, plus tokens. Search results count as input tokens,
both while Claude keeps searching in a turn and in later turns.
