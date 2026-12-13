# ADR 0001: Netlify Blobs stores and key design

- Status: Accepted (2026-12-13). Amended by ADR 0002 (`deal-jobs` tasks), ADR 0003 (no `sessions` store) and ADR 0004 (`conversations` store; the table now lists every store).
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
| `products` | `p/{productId}` | eventual | `onlyIfNew` to create, `onlyIfMatch` on edit |
| `prices` | `h/{productId}/{isoTime}-{rand6}` | eventual | `onlyIfNew` (append-only) |
| `prices` | `latest/{productId}/{storeKey}` | eventual | overwrite (one record per key) |
| `watch` | `w/{productId}` | eventual | overwrite; favorite + `restockQty` + alert rule (one record per key) |
| `alerts` | `a/{isoTime}-{productId}` | eventual | `onlyIfNew` (append-only) |
| `push` | `s/{sha256(endpoint)}` | eventual | overwrite; delete on 404/410 from the push service |
| `deal-jobs` | `job/{jobId}`, `job/{jobId}/t/{productId}` | strong | `onlyIfNew` to create, then `onlyIfMatch` (ADR 0002) |
| `proposals` | `prop/{proposalId}` | strong | `onlyIfMatch`; holds `baseSha` |
| `settings` | `settings` (one key) | strong | `onlyIfNew` for the first save, then `onlyIfMatch` with retry; never budgets (env vars, D5) |
| `usage` | `day/{YYYY-MM-DD}`, `month/{YYYY-MM}`, `user/{userId}/{YYYY-MM-DD}` | strong | `onlyIfMatch` with retry |
| `conversations` | `c/{userId}/{conversationId}` | strong | `onlyIfNew` to create, then `onlyIfMatch` per turn (ADR 0004) |

Value shapes are the types in `netlify/functions/_lib/types.ts` (the one
deal format for `prices`, `Product`, `Watch`, `Alert`, `PushRecord`,
`DealJob`/`DealTask`, `Proposal`, `Settings`, `UsageRecord`, `Conversation`).
Every record that can hold sample data has `sample: boolean`; sample records
are written only to local or dev stores (build plan §0).

- **Store names in keys:** `{storeKey}` is `normalizeStore(store)` from
  `_lib/money.ts` (lower-case letters and digits only: "Sams Club" →
  `samsclub`), never the raw name, so a key can't hold `/` or spaces.
- **Only `_lib/blobs.ts` opens stores** (`openStore(name, context, opts)`;
  production `getStore`, previews `getDeployStore`; Vera B21, S31). Opening a
  name that isn't in this table throws.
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
- `latest/` and `watch` are plain overwrites: last write wins. That's
  accepted because one owner edits them and each key holds one record; the
  history under `h/` is never overwritten, so nothing is lost for good.

## Amendments

- 2026-12-13 (ADR 0004): added `conversations`; listed `watch`, `alerts` and
  `push`, which were in docs/05 but missing here; `watch` holds `restockQty`
  (the restock list is the favorites with a quantity, build plan §0);
  `{storeKey}` normalized; value shapes point at `_lib/types.ts`.

## Options rejected

- **One store for everything with prefixes:** one consistency setting for
  all of it, so either every read is slow (strong) or jobs and counters are
  unsafe (eventual).
- **A `restock` store separate from `watch`:** two records per product that
  must agree. A quantity on the favorite is one record.
- **The raw store name in keys:** "Sam's Club" and "Sams Club" would make two
  keys for one store.
