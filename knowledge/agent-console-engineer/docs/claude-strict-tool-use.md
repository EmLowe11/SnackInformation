# Claude API: strict tool use

Source: https://platform.claude.com/docs/en/agents-and-tools/tool-use/strict-tool-use (fetched 2026-12)

- `strict: true` on a tool definition guarantees Claude's tool inputs match
  your JSON Schema, by constraining sampling to schema-valid output
  (grammar-constrained sampling).
- Without strict mode, Claude might send `"2"` instead of `2` or leave out a
  required field. With it, types and required fields always match.
- Put `"additionalProperties": false` on every object.
- The schema follows standard JSON Schema with some limits listed at
  https://platform.claude.com/docs/en/build-with-claude/structured-outputs#json-schema-limitations.
- Only the JSON schema is cached (up to 24 hours); prompts and outputs aren't
  stored for that purpose.

## Still validate on the server

Strict mode guarantees **shape**, not **meaning**. For `propose_change` the
server still checks: paths are on the allow-list and not on the deny list,
file contents aren't empty, and the total size is under the cap. If the
response stopped at `max_tokens`, the tool input is incomplete: drop it.
