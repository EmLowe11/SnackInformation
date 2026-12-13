# ADR 0001: Netlify Blobs stores and key design

- Status: Format example. The accepted version is `docs/adr/0001-blobs-key-design.md` (its `sessions` store was removed by ADR 0003)
- Date: 2026-12-13
- Deciders: software-architect; reviewed by security-expert

## Context

The app has no database server (owner decision). Netlify Blobs is a key-value
store with eventual consistency by default, strong consistency on request,
conditional writes (`onlyIfNew`, `onlyIfMatch`), 600-byte keys and prefix
listing (`knowledge/software-architect/docs/netlify-blobs.md`).

## Decision

| Store | Key pattern | Consistency | Write rule |
|---|---|---|---|
| `catalog` | `product/{productId}` | eventual | `onlyIfMatch` on edit |
| `price-history` | `obs/{productId}/{isoTime}-{rand6}` | eventual | `onlyIfNew` (append-only) |
| `deal-jobs` | `job/{jobId}` | strong | `onlyIfNew` to create, then `onlyIfMatch` |
| `proposals` | `prop/{proposalId}` | strong | `onlyIfMatch`; holds `baseSha` |
| `settings` | `settings` (one key) | strong | `onlyIfMatch` with retry |
| `budget` | `day/{YYYY-MM-DD}` | strong | `onlyIfMatch` with retry |
| `sessions` | `s/{sessionId}` | strong | `onlyIfNew`; value holds only a hash |

- IDs are made on the server (`crypto.randomUUID()`), never taken from
  the request.
- ISO time in keys sorts by time, so `list({ prefix: "obs/{productId}/" })`
  returns one product's history in order.

## Consequences

- No lost updates: every overwrite is conditional.
- Reading one product's history is one `list` plus N `get` calls; fine for a
  one-owner app. If it gets slow, add a monthly summary key.
- Eventual reads of `catalog` may be up to 60 s stale after an edit. The
  edit screen re-reads with strong consistency.
