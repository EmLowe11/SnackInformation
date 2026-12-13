# Knowledge: software-architect

Read every file here before you answer. Prefer it over memory.

- `docs/netlify-blobs.md`: stores, methods, conditional writes, consistency (60 s), limits, security
- `docs/netlify-function-types.md`: sync, streaming, background and scheduled limits and the design rules they force
- `examples/adr-0001-blobs-key-design.md`: a decision record in our format (stores, keys, consistency, write rules). The real records live in `docs/adr/` (0001 Blobs keys, 0002 deal-search fan-out, 0003 Supabase Auth); number new ones from there
- `examples/conditional-writes.mjs`: no-lost-update counter and append-only history (`node conditional-writes.mjs`)
