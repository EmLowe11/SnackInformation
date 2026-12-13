---
name: netlify-build-deploy
description: "Building and deploying Snack Deal Finder on Netlify: build settings, environment variable scopes, deploy previews, rollbacks, headers and CSP, and continuous deployment from GitHub main. Use when changing build, deploy or headers."
user-invocable: false
---

# Netlify build and deploy

- **Continuous deployment:** a push to `main` on GitHub builds and deploys production. Branches and PRs get **deploy previews**. Approved Console commits also deploy this way.
- **Build:** `netlify.toml` sets the build command, publish directory and functions directory. The build runs `scripts/build-agents.mjs` to make `netlify/functions/_generated/agents.json` from `.claude/agents/*.md`.
- **Env vars:** set in the Netlify UI with the **Functions** scope: `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (never a Supabase secret key), `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `GITHUB_OWNER`, `GITHUB_REPO`, `GITHUB_BRANCH`, `INTERNAL_JOB_SECRET`, `VAPID_PRIVATE_KEY`, `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD`, `OFF_CONTACT`, `AGENTS_ENABLED`. **Production context only:** the Claude key, GitHub token, internal secret and VAPID private key. Deploy previews get the preview Supabase project and `AGENTS_ENABLED=false`. Never give a secret a browser-exposed prefix (such as `VITE_`). Redeploy after a change.
- **Headers** (`netlify.toml` or `_headers`): `Content-Security-Policy: default-src 'self'; connect-src 'self'; img-src 'self' data: https://images.openfoodfacts.org; script-src 'self'; style-src 'self'; form-action 'self'; base-uri 'self'; frame-ancestors 'none'` (Supabase needs no CSP entry: the browser only calls `/api`), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, and `Permissions-Policy`. `sw.js` and `manifest.webmanifest` get no-cache headers.
- **Release:** check the deploy preview (QA on real phones) → publish → smoke test → keep the previous deploy ready for **instant rollback**.
- Scheduled functions run only on the published deploy.
- `netlify.toml`, `_headers` and `_redirects` are on the Console **deny list**. Change them only in reviewed development sessions.

Details: `docs/05-architecture.md`, `docs/00-official-docs-digest.md`.
