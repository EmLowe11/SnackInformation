---
name: netlify-build-deploy
description: "Building and deploying Snack Deal Finder on Netlify: build settings, environment variable scopes, deploy previews, rollbacks, headers and CSP, and continuous deployment from GitHub main. Use when changing build, deploy or headers."
user-invocable: false
---

# Netlify build and deploy

- **Continuous deployment:** a push to `main` on GitHub builds and deploys production. Branches and PRs get **deploy previews**, which open only deploy-scoped Blobs stores, never production data (Vera B21). Approved Console commits also deploy this way.
- **Build:** `netlify.toml` sets the build command, publish directory and functions directory. The build runs `scripts/build-agents.mjs` to make `netlify/functions/_generated/agents.json` from `.claude/agents/*.md`.
- **Env vars:** set in the Netlify UI with the **Functions** scope: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (never a Supabase secret key), `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `INTERNAL_JOB_SECRET`, `VAPID_PRIVATE_KEY`, `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD`, `OFF_CONTACT`, `AGENTS_ENABLED`, `APP_ORIGIN`. **Production context only:** the Claude key, GitHub token, internal secret and VAPID private key. Deploy previews get the preview Supabase project and `AGENTS_ENABLED=false`. **Branch deploys** are a third context: set each value explicitly there too (same as previews) or, recommended, turn branch deploys off (per-context UI steps are an ASSUMPTION until docs.netlify.com is reachable; see `knowledge/netlify-engineer/docs/environment-variables.md`). Never give a secret a browser-exposed prefix (such as `VITE_`). Redeploy after a change.
- **CI secret grep:** the build fails if the repo, `dist/` or the function bundle contains `sk-ant-`, `github_pat_`, `sb_secret_` or `service_role`. The function guard also refuses to start on `sb_secret_` values, `service_role` JWTs, or names matching `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`.
- **Background URL:** sync functions call background functions at `APP_ORIGIN` (ADR 0002; ASSUMPTION: an explicit variable until Remy confirms Netlify's built-in `URL` is readable at runtime), never a URL built from the `Host` header (ADR 0002).
- **Headers** (`netlify.toml` or `_headers`): `Content-Security-Policy: default-src 'self'; connect-src 'self'; img-src 'self' data: https://images.openfoodfacts.org; script-src 'self'; style-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'` (Supabase needs no CSP entry: the browser only calls `/api`), `Strict-Transport-Security: max-age=31536000; includeSubDomains` (matters most on a custom domain), `Cross-Origin-Opener-Policy: same-origin`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. `sw.js` and `manifest.webmanifest` get no-cache headers. These rules do not reach function responses, so functions set `nosniff` and `Cache-Control: no-store` themselves.
- **Release:** check the deploy preview (QA on real phones) → publish → smoke test → keep the previous deploy ready for **instant rollback**.
- Scheduled functions run only on the published deploy.
- `netlify.toml`, `_headers` and `_redirects` are on the Console **deny list**. Change them only in reviewed development sessions.

Details: `docs/05-architecture.md`, `docs/00-official-docs-digest.md`.
