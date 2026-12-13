# Netlify: background and scheduled functions

Sources (fetched 2026-12):
- https://docs.netlify.com/build/functions/background-functions/
- https://docs.netlify.com/build/functions/scheduled-functions/

## Background functions

- Turn on with `export const config = { background: true }` (preferred) or the
  older `-background` filename suffix.
- The caller gets **HTTP 202** right away; the function runs up to
  **15 minutes**.
- On failure Netlify retries: once after 1 minute, then after 2 more minutes.
  So the work must be safe to repeat (idempotent): key jobs by `jobId`.
- The return value is ignored. Write results somewhere (Netlify Blobs) and
  let the page poll.

## Scheduled functions

- `export const config = { schedule: "@daily" }` or a cron string such as
  `"0 11 * * *"`. Cron runs in **UTC**. Extensions like `@hourly` and `@daily`
  work.
- The request body is JSON with `next_run`.
- Limit **30 seconds** per run. For longer work, have the scheduled function
  start a background function.
- Scheduled functions run **only on the published (production) deploy**, not
  on deploy previews or branch deploys.
- Test with the "Run now" button in the Netlify UI, or locally with
  `netlify functions:invoke <name>`.

## Our use

- `deal-search-run`: background (Claude web search can take minutes).
- `price-alerts-daily`: scheduled, `"0 11 * * *"` (11:00 UTC = 6 or 7 a.m.
  in Sanford depending on daylight saving time). It compares prices and sends Web Push.
