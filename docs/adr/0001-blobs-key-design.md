# ADR 0001: Netlify Blobs stores and key design

- Status: Accepted (2026-12-13). Amended by ADR 0002 (`deal-jobs` tasks) and ADR 0003 (no `sessions` store).
- Date: 2026-12-13
- Deciders: software-architect; reviewed by security-expert

This is the team's first ADR. Its draft is the format example at
`knowledge/software-architect/examples/adr-0001-blobs-key-design.md`.

## Context

The app has no database server for app data (owner decision). Netlify Blobs
is a key-value store with eventual consistency by default, strong consistency
on request, conditional writes (`onlyIfNew`, `onlyIfMatch`), 600-byte keys
and prefix listing (`knowledge/software-architect/docs/netlify-blobs.md`).
Login and roles live in Supabase (ADR 0003); nothing else does.

## Decision

| Store | Key pattern | Consistency | Write rule |
|---|---|---|---|
| `products` | `p/{productId}` | eventual | `onlyIfMatch` on edit |
| `prices` | `h/{productId}/{isoTime}-{rand6}` | eventual | `onlyIfNew` (append-only) |
| `prices` | `latest/{productId}/{store}` | eventual | overwrite |
| `deal-jobs` | `job/{jobId}`, `job/{jobId}/t/{productId}` | strong | `onlyIfNew` to create, then `onlyIfMatch` (ADR 0002) |
| `proposals` | `prop/{proposalId}` | strong | `onlyIfMatch`; holds `baseSha` |
| `settings` | `settings` (one key) | strong | `onlyIfMatch` with retry; never budgets (env vars, D5) |
| `usage` | `day/{YYYY-MM-DD}`, `month/{YYYY-MM}`, `user/{userId}/{YYYY-MM-DD}` | strong | `onlyIfMatch` with retry |

- IDs are made on the server (`crypto.randomUUID()`), never taken from the
  request. `userId` is the verified JWT `sub`, never a request field.
- ISO time in keys sorts by time, so `list({ prefix: "h/{productId}/" })`
  returns one product's history in order.
- **No `sessions` store:** Supabase holds sessions (ADR 0003).

## Consequences

- No lost updates: every overwrite is conditional.
- Reading one product's history is one `list` plus N `get` calls; fine for a
  one-owner app. If it gets slow, add a monthly summary key.
- Eventual reads of `products` may be up to 60 s stale after an edit. The
  edit screen re-reads with strong consistency.
