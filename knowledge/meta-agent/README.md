# Knowledge: meta-agent

Read every file here before you answer. Prefer it over memory.

- `docs/subagent-file-format.md`: every subagent frontmatter field, and that unknown fields are ignored silently
- `docs/skill-file-format.md`: skill fields, the 1,536-character cap, why bad YAML fails quietly, what blocks preloading
- `examples/example-agent.md`: an agent file in our house format, with a "Before you answer" section
- `examples/example-skill/SKILL.md`: a small background-knowledge skill
- `examples/validate_team.py`: checks every agent and skill in `.claude/` plus each agent's knowledge folder (`python3 validate_team.py`)
