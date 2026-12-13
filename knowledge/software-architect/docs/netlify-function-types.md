# Netlify function types and their limits (for design decisions)

Sources (fetched 2026-12):
- https://docs.netlify.com/build/functions/api/
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/functions/scheduled-functions/

| Type | How | Limits that shape the design |
|---|---|---|
| Synchronous | default export `(req, context) => Response` | Execution time limit; keep under a few seconds |
| Streaming | return a `Response` with a `ReadableStream` body | 60 s, 20 MB per response |
| Background | `config.background: true` | Returns 202 at once, runs up to 15 min, retried after 1 then 2 more minutes on failure, return value ignored |
| Scheduled | `config.schedule` (cron, UTC) | 30 s per run, production deploy only |

Design rules that follow:

1. Anything that calls Claude with web search runs in a **background
   function** and writes a job record to Blobs; the page polls.
2. Background work must be **idempotent** because of retries: key by
   `jobId`, write the result with `onlyIfNew`.
3. A scheduled job only **starts** work (it calls a background function if the
   work could take more than 30 s).
4. Agent Console chat streams (under 60 s per reply).
