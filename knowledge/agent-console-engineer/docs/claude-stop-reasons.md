# Claude API: stop reasons

Source: https://platform.claude.com/docs/en/build-with-claude/handling-stop-reasons (fetched 2026-12)

Check `stop_reason` on every response **before** reading `content`.

| stop_reason | Meaning | What to do |
|---|---|---|
| `end_turn` | Claude finished | Use the response |
| `max_tokens` | Hit your `max_tokens` | Raise `max_tokens` or continue the response |
| `stop_sequence` | One of your `stop_sequences` fired | Read `stop_sequence` to see which |
| `tool_use` | Claude is calling a tool | Run the tool, send a `tool_result`. A server tool call still missing its result completes in a later response |
| `pause_turn` | A server-tool loop hit its iteration limit | Send the assistant content back to continue |
| `refusal` | Claude declined (HTTP 200) | Read `stop_details`, retry on a fallback model |
| `model_context_window_exceeded` | Response filled the context window | Treat it as truncated |

## In the Agent Console

- `pause_turn`: append `{role: "assistant", content: response.content}` and call
  again with the same tools and no new user message. Cap the loop (we use 3).
- `refusal`: show the owner a plain message ("The assistant couldn't help with
  that request."), log `stop_details`, don't retry in a loop. Server-side
  `fallbacks` can handle the retry (see the `claude-api-integration` skill).
- `max_tokens` while a `propose_change` tool input was being written: the
  input is incomplete. Never store or commit it.
- When web search and a client tool are both called in one response, the stop
  reason is `tool_use`.
