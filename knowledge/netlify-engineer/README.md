# Knowledge: netlify-engineer

Read every file here before you answer. Prefer it over memory.

- `docs/functions-api.md`: handler, `config` fields, `context`, streaming limits
- `docs/background-and-scheduled-functions.md`: 202 + 15 min + retries; cron in UTC, 30 s, production only
- `docs/environment-variables.md`: Functions scope, deploy-time values, our variable names
- `docs/custom-headers.md`: `_headers` and `[[headers]]`, and why they don't cover functions
- Also covers: HSTS, COOP, function-response headers (custom-headers); `APP_ORIGIN`, deploy contexts, branch deploys, guard patterns, CI secret grep (environment-variables)
- `examples/netlify.toml`: build, functions and security headers (parses as TOML)
- `examples/netlify/functions/prices.mjs` + `examples/invoke-locally.mjs`: a v2 function and a local test (`node invoke-locally.mjs`)
