# Claude API: streaming events

Source: https://platform.claude.com/docs/en/build-with-claude/streaming (fetched 2026-12)

Set `"stream": true` to get server-sent events (SSE). Each event has a name
(`event: message_stop`) and JSON data with the same `type`.

## Event order

1. `message_start`: a `Message` with empty `content`.
2. For each content block: `content_block_start`, any number of
   `content_block_delta`, then `content_block_stop`. Each block has an `index`
   matching its place in the final `content` array.
3. One or more `message_delta` events (top-level changes such as
   `stop_reason`). **Token counts in `message_delta.usage` are cumulative.**
4. `message_stop`.

## Also expect

- Any number of `ping` events. Ignore them.
- `error` events mid-stream, for example
  `{"type": "error", "error": {"type": "overloaded_error", "message": "Overloaded"}}`
  during high usage. The HTTP status was already 200, so handle it in the
  stream: tell the owner and let them retry.

## Delta types

- `text_delta`: `{"type": "text_delta", "text": "..."}`.
- `input_json_delta` for `tool_use` blocks: **partial JSON strings**. Join them
  and parse only at `content_block_stop`.
- If you don't need events, the SDKs can stream internally and return the
  final `Message` (`.finalMessage()` in TypeScript). Use streaming for large
  `max_tokens` so requests don't time out.

## On Netlify

Netlify Functions can stream a `Response` whose body is a `ReadableStream`
(limits: 60 s and 20 MB per streamed response). Forward text deltas to the
browser; keep tool inputs on the server.
