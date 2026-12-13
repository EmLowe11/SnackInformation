---
name: rate-spend-limits
description: "Rate limits and Claude API spend limits for Snack Deal Finder: Netlify rateLimit config, daily quotas, the budget ledger from usage, the Console workspace spend limit, per-request caps and the kill switch. Use when building or reviewing any call that costs money or could be abused."
user-invocable: false
---

# Rate and spend limits

## Rate limits (`config.rateLimit`, per IP and domain)
Login 5 per 60 s · chat 20 per 60 s · deal search 5 per 60 s · approve 5 per 60 s. Plus per-user daily quotas in Blobs `usage` (messages, searches, proposals).

## Spend limits (three layers)
1. **Claude Console:** a dedicated workspace for this app, an API key from it, and a monthly spend limit with alerts (set by the owner).
2. **App budget ledger** (`_lib/budget.ts`, Blobs `usage` with strong consistency and `onlyIfMatch`): before each call, estimate the worst case = input estimate + `max_tokens` × output price + `max_uses` × $0.01, and refuse if it is over the remaining daily or monthly budget. After the call, record the real `usage` (input, output and cache tokens, and `server_tool_use.web_search_requests`).
3. **Per-request caps:** `max_tokens`, `max_uses`, explicit `effort`, a turn cap per conversation, and the kill switch `AGENTS_ENABLED=false`.

## Prices (from a table in code)
Opus 5.5 $4 / $20 per MTok · Sonnet 5.5 $2 / $10 · Haiku 5.5 $0.10 / $0.50 · web search $10 per 1,000.

- Working default budget: $25 a month and $2 a day, with manual deal searches only, until the owner decides (`docs/08-owner-decisions.md` D5).
- Show the owner spend today and this month in the Console, and the estimated cost before a deal search.
