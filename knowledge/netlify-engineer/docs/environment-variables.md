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

| Name | Scope | Notes |
|---|---|---|
| `ANTHROPIC_API_KEY` | Functions | Claude API key; spend limit set in the Claude Console |
| `GITHUB_TOKEN` | Functions | Fine-grained, this repo only, Contents read/write |
| `GITHUB_REPO` | Functions | `owner/name` |
| `CLAUDE_MODEL` | Functions | Model ID, so it can change without a code edit |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Functions | Web Push keys |
| `OFF_CONTACT` | Functions | Contact for the Open Food Facts User-Agent |
| `OWNER_PASSWORD_HASH` | Functions | Hash only, never the password |
