# Netlify Blobs

Source: https://docs.netlify.com/build/data-and-storage/netlify-blobs/ (fetched 2026-12)

## Stores

- `getStore(name, { consistency, region, siteID, token })`: a **site-wide**
  store. Data persists across deploys and is shared by all deploy contexts
  (production, previews, branches). In functions, `siteID` and `token` are set
  for you.
- `getDeployStore(name, ...)`: a store scoped to one deploy.
- Site-wide stores don't follow your functions region automatically; set
  `region` if it matters. Changing a region doesn't move existing data.

## Methods

`set`, `setJSON(key, value, { metadata, onlyIfMatch, onlyIfNew })`, `get(key, { consistency, type })`,
`getWithMetadata`, `getMetadata`, `list({ directories, paginate, prefix })`,
`listStores`, `delete`, `deleteAll`.

- `set`/`setJSON` resolve to `{ modified, etag }`. `modified` says whether a
  new entry was written; `etag` is present only when it was.
- `onlyIfNew: true`: write only if the key doesn't exist.
- `onlyIfMatch: etag`: write only if the entry exists and its ETag matches.
  Use these two for **atomic, conditional writes** (no lost updates).
- If several writes hit the same key without conditions, **the last write
  wins**.
- `list` with `prefix` filters keys; keys with `/` can be browsed like
  folders with `directories: true`. Pagination is automatic unless you set
  `paginate`.

## Consistency

- Default is **eventual**: data lives in one region and is cached at the edge.
  New blobs are available immediately; **updates and deletions reach every
  edge location within 60 seconds**.
- Opt in to **strong** consistency per store (`getStore({ name, consistency: "strong" })`)
  or per read. Reads are slower. The Netlify CLI always uses strong.

## Limits

- Store names: no `/` or `:`, at most 64 bytes.
- Keys: not empty, can't start with `/`, at most 600 bytes, any Unicode.
- Object size up to 5 GB; metadata up to 2 KB.

## Security

Blobs are encrypted at rest and in transit and only reachable through your
own site. **Don't let requests read arbitrary keys.** Treat user input as
unsafe and scope keys with values callers can't tamper with.

## Our choices

- Store names are in ADR 0001 and `docs/05-architecture.md`: `products`, `prices`,
  `watch`, `alerts`, `push`, `deal-jobs`, `proposals`, `settings`, `usage`. There is
  no `sessions` store (Supabase holds sessions, ADR 0003) and budgets are env
  vars, not a store (D5).
- Strong consistency for `deal-jobs`, `proposals`, `settings` and `usage` (a
  stale read there is a bug). Eventual is fine for `products`, `prices`,
  `watch`, `alerts` and `push` reads.
- Price history is append-only: one key per observation, never overwritten
  (`onlyIfNew`).
- Counters (`usage`), `settings`, `proposals` and `deal-jobs` tasks use `onlyIfMatch` with retry.
