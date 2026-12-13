---
name: claude-api-integration
description: "Calling the Claude API from Netlify Functions for Snack Deal Finder: model and effort settings, tool use with strict tools, stop reasons, streaming, refusal fallback, and the structured-output and citations conflict. Use when writing or reviewing any Claude API call."
user-invocable: false
---

# Claude API integration (server side only)

- **SDK:** `@anthropic-ai/sdk` in Netlify Functions only. Key in `ANTHROPIC_API_KEY` (Functions scope). Never in the browser.
- **Model:** `claude-opus-5-5` by default ($4 in / $20 out per MTok). Use only exact IDs. Thinking is always on and **cannot** be disabled: omit `thinking` or send `{type: "adaptive"}`. Effort defaults to `medium`, so **set `output_config.effort` explicitly**.
- **Tools:** forced `tool_choice` `any` or `tool` returns **400**. Use `auto` with `strict: true` tools, and steer from the prompt.
- **Refusal fallback:** beta `server-side-fallback-2026-07-01` with `fallbacks: "default"`.
- **Always handle `stop_reason`:** `end_turn`, `tool_use`, `pause_turn` (send the conversation back to continue a server-tool turn), `max_tokens` (partial: say so), and `refusal` (check it before reading `content`).
- **Structured output** (`output_config.format`) **can't be combined with citations**, so it can't be used with web search. Use a strict `submit_deals` tool instead, or a second extraction call.
- **Streaming** for chat (60 s function limit). Long jobs go to background functions, and the client polls.
- **Budget:** before each call, check the worst-case cost against the ledger. After it, record `usage` (see `rate-spend-limits`).
- **Agent Console:** the system prompt comes from `agents.json` and stays server-side. Send at most one Console tool per agent.

Details: `docs/00-official-docs-digest.md`, `docs/02-deal-finder-agent.md`, `docs/06-agent-console-and-security.md`.
