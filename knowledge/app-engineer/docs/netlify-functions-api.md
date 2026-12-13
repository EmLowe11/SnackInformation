# Netlify Functions: API and config

Sources (fetched 2026-12):
- https://docs.netlify.com/build/functions/api/
- https://docs.netlify.com/build/functions/configuration/
- https://docs.netlify.com/build/functions/overview/

## Handler

```ts
import type { Config, Context } from "@netlify/functions";
export default async (req: Request, context: Context) => new Response("ok");
export const config: Config = { path: "/api/hello", method: ["GET"] };
```

Web-standard `Request` in, `Response` out. A Fetchable form
(`export default { fetch(req, context) {...} }`) also works.

## `config` fields

| Field | Use |
|---|---|
| `path` | URL path(s) the function serves, with params like `/api/prices/:id` |
| `excludedPath` | Paths to skip |
| `method` | Allowed HTTP methods |
| `preferStatic` | Serve a static file instead when one exists at the path |
| `rateLimit` | `{ action: "rate_limit" \| "rewrite", aggregateBy: ["ip", "domain"], to, windowSize, windowLimit }` |
| `background` | `true` makes it a background function (see `background-functions.md`) |
| `schedule` | Cron expression for a scheduled function |
| `region`, `memory`, `vcpu` | Placement and size |

## `context`

`cookies`, `deploy`, `geo`, `ip`, `params` (path params), `requestId`, `site`,
`user`, and `waitUntil(promise)` to finish work (such as logging) after the
response is sent.

## Limits to remember

- Synchronous functions have an execution time limit; long work goes to a
  background function.
- Streamed responses: up to **60 seconds** and **20 MB**.
