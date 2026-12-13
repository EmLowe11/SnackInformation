# Architecture decision records

One file per decision: `NNNN-short-title.md`, numbered in order, never reused.
Format: Status, Date, Deciders, Context, Decision, Consequences, Options
rejected (see `knowledge/software-architect/examples/adr-0001-blobs-key-design.md`,
the format example). Owner answers live in `../08-owner-decisions.md`.

| # | Title | Status |
|---|---|---|
| [0001](0001-blobs-key-design.md) | Netlify Blobs stores and key design | Accepted (2026-12-13); `sessions` store removed by 0003; `conversations` added and table completed by 0004 |
| [0002](0002-deal-search-fan-out.md) | Per-product background fan-out with checkpoints for deal searches | Accepted (owner approved A14, 2026-12-13) |
| [0003](0003-supabase-auth.md) | Supabase Auth: login, roles, token check in every function | Accepted (D7); four parts await the owner (Q20–Q23) |
| [0004](0004-build-dev-overrides-knowledge-conversations.md) | Static vanilla front end built to `dist/`, dev-only upstream overrides, agent knowledge bundling, `conversations` store | Accepted (2026-12-13); knowledge bundling is a build-plan working default (owner to confirm) |
