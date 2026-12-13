# Running the examples

All code examples check themselves and print `PASS` (or exit with an error).
Last full run: 2026-12-13, Node 22, Python 3, Chromium via Playwright. All pass.

The Supabase examples need three test-only packages that the repo doesn't
install: `@electric-sql/pglite` (0.6.x, real Postgres in-process),
`@supabase/supabase-js` (2.x) and `jose` (6.x). Install them anywhere
(`npm i @electric-sql/pglite @supabase/supabase-js jose` in a scratch folder)
and point `NODE_PATH` at that folder's `node_modules`.

```bash
node knowledge/pricing-margin-analyst/examples/money.mjs
node --test knowledge/pricing-margin-analyst/examples/money.test.mjs
node knowledge/price-data-integrator/examples/off-lookup.mjs
node knowledge/price-data-integrator/examples/web-search-leads.mjs
node knowledge/deal-finder/examples/web-search-leads.mjs
node knowledge/deal-finder/examples/validate-deals.mjs
node knowledge/agent-console-engineer/examples/git-commit-flow.mjs
node knowledge/agent-console-engineer/examples/pause-turn-loop.mjs
node knowledge/agent-console-engineer/examples/read-agent-files.mjs
node knowledge/security-expert/examples/request-guards.mjs
node knowledge/security-expert/examples/session-token.mjs
node knowledge/security-expert/examples/path-allowlist.mjs
node knowledge/netlify-engineer/examples/invoke-locally.mjs
python3 -c "import tomllib; tomllib.load(open('knowledge/netlify-engineer/examples/netlify.toml','rb'))"
node knowledge/software-architect/examples/conditional-writes.mjs
node knowledge/pwa-mobile-expert/examples/check-manifest.mjs
node knowledge/pwa-mobile-expert/examples/offline-test.mjs          # needs playwright + Chromium
node knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs
node knowledge/app-engineer/examples/deal-card-test.mjs             # needs playwright + Chromium
node knowledge/jade/examples/check-outreach-email.mjs
node knowledge/orchestrator/examples/route-handoffs.mjs
python3 knowledge/meta-agent/examples/validate_team.py               # needs PyYAML
NODE_PATH=<deps>/node_modules node --test knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs   # needs @electric-sql/pglite
NODE_PATH=<deps>/node_modules node knowledge/supabase-auth-engineer/examples/function-guard.mjs            # needs jose
NODE_PATH=<deps>/node_modules node knowledge/supabase-auth-engineer/examples/client-key-check.mjs          # needs @supabase/supabase-js
QA_MODULES=$PWD/package.json node knowledge/qa-engineer/examples/mobile-a11y-check.mjs   # needs playwright + @axe-core/playwright
npx vitest run knowledge/qa-engineer/examples/format-money.test.mjs  # needs vitest installed
```

The fixtures in `examples/fixtures/` are hand-made samples in the documented
response shapes, not recorded live responses. No example calls a live API.
