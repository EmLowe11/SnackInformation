# Netlify: environment variables for functions

Source: https://docs.netlify.com/build/functions/environment-variables/ (fetched 2026-12)

- Set variables in the Netlify UI, CLI or API, with the **Functions** scope
  for anything a function reads. Read them with `Netlify.env.get("NAME")` or
  `process.env.NAME`.
- Values are read **at deploy time**: change a variable, then redeploy.
- Variables written in `netlify.toml` are **not** visible to functions at
  runtime. Never put secrets there anyway: the file is in the repo.
- Netlify gives functions some read-only values at runtime, such as `URL`
  (the site's main address), `SITE_NAME` and `SITE_ID`.

## Our variables (names only, never values in the repo)

Updated 2026-12-13 for Supabase Auth (ADR 0003) and Vera's A17 fixes.

| Name | Scope | Production | Deploy previews | Notes |
|---|---|---|---|---|
| `SUPABASE_URL` | Functions | production project | **preview project** | `https://<project-ref>.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Functions | production key | preview key | `sb_publishable_...` only |
| `ANTHROPIC_API_KEY` | Functions | yes | **not set** | Spend limit set in the Claude Console |
| `GITHUB_TOKEN` | Functions | yes | **not set** | Fine-grained, this repo only, Contents read/write |
| `GITHUB_REPO` | Functions | yes | not needed | `owner/name` |
| `INTERNAL_JOB_SECRET` | Functions | yes | **not set** | Second proof on sync → background calls (ADR 0002) |
| `CLAUDE_MODEL` | Functions | optional | not needed | Override for one alias's model ID, so it can change without a code edit |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Functions | yes | **not set** | Web Push keys |
| `OFF_CONTACT` | Functions | yes | yes | Contact for the Open Food Facts User-Agent (the one name; `OFF_USER_AGENT` is retired) |
| `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD` | Functions | `2`, `25` (D5) | `0` | Budgets live only here, never in data files |
| `AGENTS_ENABLED` | Functions | `true` | **`false`** | Kill switch |

- **Never set** a Supabase secret key (`sb_secret_...`) or `service_role`
  key in any context. The function guard refuses to start if one exists.
- **Removed:** `SESSION_SECRET`, `OWNER_PASSWORD_HASH` (D4 superseded by D7).
- Why previews differ: a deploy preview runs code that isn't approved yet
  (including the "commit to a branch first" Console variant). It must not
  reach production logins, the Claude key or the GitHub token.
- ASSUMPTION: per-deploy-context values are set in the Netlify UI on each
  variable ("different value for each deploy context"). The saved Netlify
  note above doesn't cover contexts; Remy confirms against the Netlify docs
  and adds the source link before the owner does this.

## Supabase redirect URLs per environment

| Environment | Supabase project | Site URL | Redirect allow list |
|---|---|---|---|
| Production | production | `https://<site>.netlify.app` (or the custom domain) | exact `https://<site>.netlify.app/api/auth/callback` and `/api/auth/confirm` |
| Deploy previews | preview | `https://<site>.netlify.app` | `https://*--<site>.netlify.app/api/auth/*` (Supabase's documented Netlify pattern uses `**`; we use `*`, which can't cross `.` or `/`, so `https://evil.example/x--<site>.netlify.app/...` can't match) |
| Local (`netlify dev`) | preview | | `http://localhost:8888/**` while developing only |

Source for the patterns: `knowledge/supabase-auth-engineer/docs/redirect-urls-and-site-url.md`
(https://supabase.com/docs/guides/auth/redirect-urls). Google's redirect URI
is always the Supabase callback, exact, never a Netlify URL.
