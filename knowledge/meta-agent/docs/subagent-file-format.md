# Claude Code: subagent file format

Source: https://code.claude.com/docs/en/sub-agents (fetched 2026-12)

A subagent is a Markdown file in `.claude/agents/`: YAML frontmatter between
`---` lines, then the system prompt. The body **replaces** the Claude Code
system prompt; `CLAUDE.md` still loads (unless `omitClaudeMd: true`).

## Frontmatter fields

| Field | Required | Notes |
|---|---|---|
| `name` | Yes | Unique, up to 256 characters |
| `description` | Yes | When Claude should delegate to it. Keep short: all custom descriptions over 15,000 tokens total trigger a startup warning |
| `tools` | No | Comma list or YAML list; inherits all if omitted |
| `disallowedTools` | No | Removed from the inherited or listed tools |
| `model` | No | `sonnet`, `opus`, `haiku`, `fable`, a full model ID, or `inherit` |
| `permissionMode` | No | `default`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`, `plan` |
| `maxTurns` | No | Stops and returns partial output at the limit |
| `skills` | No | Skills preloaded at startup; **full skill content is injected** |
| `mcpServers`, `hooks`, `memory` (`user`/`project`/`local`) | No | |
| `background` | No | Keep it in the background even when Claude would wait |
| `omitClaudeMd` | No | Start without CLAUDE.md files |
| `effort` | No | Effort level while this agent is active |
| `isolation` | No | `worktree` for an isolated copy of the repo |
| `color` | No | `red`, `blue`, `green`, `yellow`, `purple`, `orange`, `pink`, `cyan` |
| `initialPrompt` | No | First turn when run as the main agent with `--agent` |

- Multi-word fields are **camelCase** and must match exactly. **Unknown
  fields are ignored without an error.** That's why our Console-only fields
  (`personality`, `console_tools`) are safe, and also why a typo like
  `maxturns` silently does nothing. Find typos with `claude --debug`.
- `Agent(type)` in `tools` restricts spawning only for the main thread
  (`claude --agent`).
- Project subagents are found by walking up from the working directory; if two
  `.claude/agents/` folders define the same `name`, one wins.
