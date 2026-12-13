# Claude Code: skill file format

Source: https://code.claude.com/docs/en/skills (fetched 2026-12)

A skill is a folder with a `SKILL.md`: YAML frontmatter between `---`
markers (the opening `---` must be the **first line**), then Markdown
instructions. Project skills live in `.claude/skills/<name>/SKILL.md`.

**If the YAML doesn't parse, the skill still loads with no fields set.**
So a broken description fails quietly. Validate the YAML (quote any value that
contains `: `).

## Frontmatter fields

| Field | Notes |
|---|---|
| `name` | Command name; defaults to the folder name |
| `description` | Recommended. What it does and when to use it, key use first. `description` + `when_to_use` are **cut at 1,536 characters** in the listing |
| `when_to_use` | Extra trigger phrases; counts toward the 1,536 cap |
| `user-invocable` | `false` hides it from the `/` menu (background knowledge). Default `true` |
| `disable-model-invocation` | `true` = only the user can run it; **also stops it being preloaded into subagents** |
| `allowed-tools` / `disallowed-tools` | Tools pre-approved / removed while the skill is active |
| `model`, `effort` | For the turn when run with `/name` |
| `context: fork` + `agent` + `background` | Run the skill in a forked subagent |
| `paths` | Globs of files that activate the skill |
| `hooks`, `shell`, `arguments`, `argument-hint`, `metadata`, `license`, `compatibility` | Less common |

## Our conventions

- Team skills use `user-invocable: false` and never
  `disable-model-invocation: true` (that would block `skills:` preloading).
- Descriptions are written with `json.dumps` so they are always valid YAML.
