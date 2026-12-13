# Claude Code subagents: what matters for running the team

Source: https://code.claude.com/docs/en/sub-agents (fetched 2026-12)

## How a subagent sees the world

- Each subagent runs in **its own context window** with its own system prompt,
  tool access and permission rules. Its requests count toward the same usage.
- The agent file's body **replaces** the Claude Code system prompt. The
  subagent gets that prompt plus basic environment details (like the working
  directory). `CLAUDE.md` and project memory still load.
- It does **not** get your conversation. **Put everything it needs in the
  task prompt:** goal, files, constraints, owner decisions, what to return.
- `skills:` in its frontmatter preloads the **full** skill text at startup.

## Parallel and in sequence

- **Parallel research:** for independent work, spawn several subagents at
  once; each works alone, then you combine the findings.
- Warning from the docs: every subagent's result returns to your context, and
  each spends its own tokens. Ask for **short, structured reports**.
- **Chain subagents** for multi-step work: each one finishes and returns, and
  you pass the relevant part to the next.

## Foreground and background

- Foreground subagents block until done; permission prompts pass through.
- Background subagents run concurrently; a permission prompt is shown in the
  main session naming the subagent that asks.
- With nothing configured, most subagents spawned from the main conversation
  start in the background.

## Nesting

- A subagent can spawn its own subagents up to **three layers** below the main
  conversation (`CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` changes this). At the
  limit the `Agent` tool is withheld.
- The `Agent(agent_type)` allowlist in `tools` applies **only** to an agent run
  as the main thread with `claude --agent`. In a subagent, listing `Agent` just
  lets it spawn (within the depth limit).
- **Our rule:** only the orchestrator has `Agent`. Specialists don't spawn;
  they end their report with handoff lines and the orchestrator routes them.
