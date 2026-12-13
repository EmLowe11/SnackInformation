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
| `APP_ORIGIN` | Functions | `https://<site>.netlify.app` or custom domain | the preview URL (or use `DEPLOY_URL`) | Base for sync → background calls; never from the Host header |
| `OFF_CONTACT` | Functions | yes | yes | Contact for the Open Food Facts User-Agent (the one name; `OFF_USER_AGENT` is retired) |
| `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD` | Functions | `2`, `25` (D5) | `0` | Budgets live only here, never in data files |
| `AGENTS_ENABLED` | Functions | `true` | **`false`** | Kill switch |

- **Never set** a Supabase secret key (`sb_secret_...`) or `service_role`
  key in any context. The function guard refuses to start if it finds any of:
  a value starting with `sb_secret_`; a value that is a JWT whose `role` claim
  is `service_role`; or any variable name matching
  `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`.
- **CI / build secret grep:** the build fails if the repo, `dist/` or the
  function bundle contains `sk-ant-`, `github_pat_`, `sb_secret_` or
  `service_role` (and the three-part JWT shape with a `service_role` claim).
  Example: `grep -rEn 'sk-ant-|github_pat_|sb_secret_|service_role' . --exclude-dir=node_modules --exclude-dir=.git`
  (allow-list the docs and the guard's own pattern list by path, not by
  weakening the pattern).
- **`APP_ORIGIN` for internal calls:** the sync function calls the background
  function at `${APP_ORIGIN}/.netlify/functions/<name>`, never at a URL built from
  the `Host` or `X-Forwarded-Host` header (ADR 0002 change: a forged Host would
  send the user token and `x-internal-secret` to an attacker). Source: our own
  `APP_ORIGIN` env var (Functions scope, per context), falling back to Netlify's
  read-only `URL` (production) or `DEPLOY_URL` (the current deploy). ASSUMPTION:
  `DEPLOY_URL` is available at runtime like `URL`; the saved note covers `URL`
  only. Confirm on the first deploy preview. Refuse to call if none is set.
- **Removed:** `SESSION_SECRET`, `OWNER_PASSWORD_HASH` (D4 superseded by D7).
- Previews use deploy-scoped Blobs stores only (`_lib/blobs.ts` `openStore`, Vera B21).
- Why previews differ: a deploy preview runs code that isn't approved yet
  (including the "commit to a branch first" Console variant). It must not
  reach production logins, the Claude key or the GitHub token.
- ASSUMPTION: per-deploy-context values are set in the Netlify UI on each
  variable ("different value for each deploy context": Production, Deploy
  Previews, Branch deploys, Local development). docs.netlify.com was not
  reachable from this session (2026-12-13), so there is no verified source
  link yet. Likely page: https://docs.netlify.com/build/environment-variables/get-started/
  (unverified). Confirm before the owner does this.

## Deploy contexts and branch deploys (N-fix, 2026-12-13)

- **Production-only secrets:** `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`,
  `INTERNAL_JOB_SECRET`, `VAPID_PRIVATE_KEY` are set for the Production
  context only. Deploy previews and branch deploys get no value.
- **Branch deploys are a third context** that is easy to forget. A branch deploy
  would otherwise fall back to whatever the variable's "all contexts" value is.
  So for every variable in the table, set the Branch deploys value explicitly
  (preview Supabase project, `AGENTS_ENABLED=false`, budgets `0`, secrets
  unset).
- **Recommendation: turn branch deploys off** (Site configuration, Build and
  deploy, Branches: "None" or only `main`). We only need production and PR
  deploy previews. Fewer contexts means fewer places for a production secret
  to leak. If the owner wants them on, set the values above first.
- Preview Supabase project: never the production project, and its redirect
  allow list is the table below. The preview deploy must not be able to
  sign in to a production account.
- Release check: after setting values, open a deploy preview and confirm
  `AGENTS_ENABLED=false` behavior and that the Claude and GitHub calls fail
  closed. Rollback: delete the context value or restore the previous deploy.

## Supabase redirect URLs per environment

| Environment | Supabase project | Site URL | Redirect allow list |
|---|---|---|---|
| Production | production | `https://<site>.netlify.app` (or the custom domain) | exact `https://<site>.netlify.app/api/auth/callback` and `/api/auth/confirm` |
| Deploy previews | preview | `https://<site>.netlify.app` | `https://*--<site>.netlify.app/api/auth/*` (Supabase's documented Netlify pattern uses `**`; we use `*`, which can't cross `.` or `/`, so `https://evil.example/x--<site>.netlify.app/...` can't match) |
| Local (`netlify dev`) | preview | | `http://localhost:8888/**` while developing only |

Source for the patterns: `knowledge/supabase-auth-engineer/docs/redirect-urls-and-site-url.md`
(https://supabase.com/docs/guides/auth/redirect-urls). Google's redirect URI
is always the Supabase callback, exact, never a Netlify URL.
