# ADR 0002: Per-product background fan-out with checkpoints for deal searches

- Status: **Accepted** (owner approved work item A14, 2026-12-13). Amended 2026-12-13 after
  the security review (Vera N15): queued tasks start only from a POST; background URL from `APP_ORIGIN`
- Date: 2026-12-13
- Deciders: software-architect (Iris); reviewed by security-expert (Vera)
- Changes: `../02-deal-finder-agent.md` (flow), `../05-architecture.md` (functions, Blobs),
  `../06-agent-console-and-security.md` (internal calls), ADR 0001 (`deal-jobs` keys)

## Context

One multi-store deal search runs 5 to 15 web searches plus reasoning, which
can pass the 60 s sync limit. Background functions run up to 15 minutes, answer
`202` at once, and are **retried after 1 and then 2 minutes on error**
(`knowledge/software-architect/docs/netlify-function-types.md`). One big
background run for a whole list wastes every finished product when it fails
late, and a retry would pay for all the searches again. Searches are manual
only (D5), within $2 a day and $25 a month. Only a `super_admin` may start one
(ADR 0003, Q21).

## Decision

1. **Start (sync):** `POST /api/deal-search` with up to 10 product IDs. The
   guard checks the token and `super_admin` role (ADR 0003). The function
   checks the kill switch and rate limit, estimates the worst-case cost for
   all products, and refuses if the remaining daily or monthly budget is
   smaller. It writes `deal-jobs/job/{jobId}` (`onlyIfNew`) with one task per
   product (`queued`), the user ID, and each task's reserved budget. It
   returns `{ jobId }`.
2. **Fan out:** the same function calls the background function once **per
   product**, `POST /api/deal-search-run` with `{ jobId, productId }`, the
   header `x-internal-secret: INTERNAL_JOB_SECRET`, and the user's access token
   forwarded in `Authorization: Bearer` (so the background function can run
   the same guard). At most 3 run at once.
   - **Starting the rest (amended 2026-12-13, Vera N15):** queued tasks are
     started only from a **POST**: `POST /api/deal-jobs/{jobId}/continue`
     (guarded, `super_admin`, owner of the job, `Origin` check, rate-limited).
     The page sends it while it polls and sees a free slot. It claims each
     task `queued → starting` with `onlyIfMatch`, so two clicks or two tabs
     can't start the same task twice. The `GET` poll handler never starts
     work (GET never changes app state, ADR 0003 §4).
   - **Background URL:** the sync function builds the background URL from the
     env var `APP_ORIGIN` (for example `https://<site>`), **never** from the
     request's `Host` or `X-Forwarded-Host` header, so a forged header can't
     send the internal secret and the user's token to another host.
3. **Run (background, per product):**
   - Guard: internal secret **and** a valid `super_admin` token. Kill switch checked again.
   - **Claim the task:** conditional write `queued → running` with
     `onlyIfMatch` on the task's ETag. If the write fails, or the task is
     already `done` or `failed`, exit at once. That makes Netlify's retries safe.
   - **Checkpoint:** after each Claude turn (including each `pause_turn`
     resume), save the turn count, the raw assistant content needed to resume,
     and the usage so far to `deal-jobs/job/{jobId}/t/{productId}`
     (`onlyIfMatch`). A retry resumes from the checkpoint instead of searching again.
   - Cap: `max_uses` per product (default 5), at most 3 resumes, `max_tokens` fixed.
   - Finish: validate with `submit_deals` rules (`../02-deal-finder-agent.md`),
     write leads with `source: "agent_lead"` and `status: "unconfirmed"`, record
     the real `usage` in the budget ledger, release the unused reservation,
     and mark the task `done` (or `failed` with a short reason).
4. **Poll:** `GET /api/deal-jobs/{jobId}` (guarded, `super_admin`, owner of
   the job) returns per-product status, so results appear one product at a time.
   It is read-only.
5. **Expired token:** if a retry finds the forwarded token expired (more than
   1 hour later), the task ends `failed: sign-in expired` and the owner runs it again.

## Consequences

- A failure costs one product, not the whole list; retries don't pay twice.
- The ledger never overspends: money is reserved before any call and settled after.
- The UI shows partial results early.
- More Blobs writes per job (one key per task); fine at this scale.
- Background functions now require two proofs (the internal secret and a user
  token). There are no scheduled functions while searches stay manual (D5).
- Background functions are the **only** functions that accept the token in
  `Authorization: Bearer`; every sync function reads it from the cookie only
  (ADR 0003 §5).
- Trade-off accepted: if the owner closes the page, queued products wait until
  the page is open again (the runs already started still finish).

## Options rejected

- **One background run per job:** a late failure loses everything, and a retry
  pays for every search again.
- **Scheduled sweeps:** the owner chose manual searches only (D5).
- **Internal secret alone for background calls:** breaks the owner's rule that
  every function checks the token and role (D7).
- **Start queued tasks from the GET poll handler:** a GET that spends money
  breaks "GET never changes app state"; the access cookie is `SameSite=Lax`,
  so a cross-site link could trigger it.
- **Each background run starts the next one:** chains the forwarded token
  through more hops and keeps working after the owner has left; harder to stop.
- **Build the background URL from the `Host` header:** a spoofed header could
  leak `INTERNAL_JOB_SECRET` and the token.
