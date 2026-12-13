---
name: agent-authoring
description: "How to write and revise the team's Claude Code subagent files (.claude/agents/*.md) and project skills (.claude/skills/*/SKILL.md): frontmatter fields, the skills preload field, model and effort choice, and Console-only fields. Use when creating or changing an agent or skill."
user-invocable: false
---

# Agent and skill authoring

## Subagent file (`.claude/agents/<name>.md`)
- YAML frontmatter must start on line 1. `name` (lowercase, hyphens, no `:`) and `description` (when to delegate) are required.
- Claude Code fields used here: `tools` (comma list; omit `Agent` so only the orchestrator can spawn agents), `model` (`opus`, `sonnet`, `haiku`, `fable`, a full ID, or `inherit`), `effort` (`low` to `max`), `color`, and `skills` (a list of project skill names; the **full** skill text is preloaded at startup, up to 32 names).
- **Model choice** (see `docs/agent-brains.md`): `opus` for hard reasoning where mistakes are costly (orchestrator, architect, security, agent console); `sonnet` for strong everyday engineering, design, deal finding and writing; `haiku` for small, well-defined jobs (none yet). Change a model only with a before-and-after test (`agent-evaluation`).
- **Console-only fields** (Claude Code ignores unknown fields silently): `display_name` (the agent's first name), `personality` (one line shown in the Agent Console, starting with the name) and `console_tools` (`[]`, `[web_search]` or `[propose_change]`, never both; see `agent-safety`).
- The body is the system prompt. The subagent does **not** get the Claude Code system prompt or the parent conversation.
- Changes are picked up within seconds, with no restart.

## Skill (`.claude/skills/<name>/SKILL.md`)
- Frontmatter: `name`, `description` (key use first; with `when_to_use` it is cut at 1,536 characters), and `user-invocable: false` for background knowledge.
- Never set `disable-model-invocation: true` on a skill that agents preload. Such skills can't be preloaded.
- Keep the body short (it costs context in every agent that preloads it). Put details in `docs/` and link to them.

## Rules for this team
- Each skill has one owner (★ in `docs/expert-roster.md`). Edit the roster and the agent's `skills:` list together.
- Agent files change only in Claude Code sessions with review. The Console denies `.claude/**`.
- After a change, run the agent on its test prompts (`agent-evaluation`).
