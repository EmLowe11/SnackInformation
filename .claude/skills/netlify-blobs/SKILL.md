---
name: netlify-blobs
description: "Storing Snack Deal Finder data in Netlify Blobs: stores and key patterns, append-only price history, strong vs eventual consistency, and conditional writes. Use when reading or writing app data."
user-invocable: false
---

# Netlify Blobs

- Only `netlify/functions/_lib/blobs.ts` imports `@netlify/blobs` (a unit test fails on any other import). Functions call `openStore(name, context, opts)`: production opens `getStore`, `deploy-preview` and `branch-deploy` open `getDeployStore`, a missing or unknown context throws (503). Previews never open production stores (Vera B21, docs/05 Data storage). No credentials needed inside functions.
- **Consistency:** eventual by default (up to 60 s). Use `openStore(name, context, { consistency: "strong" })` for `deal-jobs`, `proposals`, `settings` and `usage`. There is **no `sessions` store**: Supabase holds sessions (ADR 0003).
- **Last write wins, no locks.** Avoid conflicts with **one record per key** and **append-only history**. Use `setJSON(key, value, { onlyIfNew: true })` to create, and `{ onlyIfMatch: etag }` with a retry loop for counters (`usage`).
- **Keys** up to 600 bytes; metadata up to 2 KB; `list({ prefix })` for ranges.

| Store | Keys |
|---|---|
| `products` | `p/{productId}` |
| `prices` | `h/{productId}/{isoTime}-{rand}` (history), `latest/{productId}/{store}` |
| `watch` | `w/{productId}` |
| `alerts` | `a/{isoTime}-{productId}` |
| `push` | `s/{hash(endpoint)}` |
| `deal-jobs` | `job/{jobId}`, `job/{jobId}/t/{productId}` (strong; `onlyIfNew` then `onlyIfMatch`, ADR 0002) |
| `proposals` | `prop/{proposalId}` (strong, `onlyIfMatch`, holds `baseSha`) |
| `settings` | `settings` (one key; strong, `onlyIfMatch` with retry; stores, counties, divisors, fees; never budgets, those are env vars) |
| `usage` | `day/{yyyy-mm-dd}`, `month/{yyyy-mm}`, `user/{userId}/{yyyy-mm-dd}` (strong + `onlyIfMatch`; `userId` = verified JWT `sub`) |

- Wrap access in `_lib/blobs.ts` (the only importer of `@netlify/blobs`). Tests use a local or in-memory store.
- Never store secrets or raw session tokens in plain form (store hashes).

Details: `docs/adr/0001-blobs-key-design.md`, `docs/05-architecture.md`.
