# Knowledge: agent-console-engineer

Read every file here before you answer. Prefer it over memory.

- `docs/claude-stop-reasons.md`: every `stop_reason` and what the Console does with it
- `docs/claude-streaming.md`: SSE event order, ping and error events, partial JSON for tool inputs
- `docs/claude-strict-tool-use.md`: `strict: true` and why the server still validates
- `docs/github-git-data-commit.md`: the five GitHub REST calls for one atomic commit, status codes, token permission
- `examples/git-commit-flow.mjs`: approve → one commit, fast-forward only, stale-base check (`node git-commit-flow.mjs`)
- `examples/pause-turn-loop.mjs`: continue on `pause_turn`, stop safely on refusal and truncation (`node pause-turn-loop.mjs`)
- `examples/read-agent-files.mjs`: read `.claude/agents/*.md` for the Console (`node read-agent-files.mjs`, from this folder)
