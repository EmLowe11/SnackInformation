---
name: github-commits-api
description: "Committing owner-approved Agent Console changes to GitHub from a Netlify Function: the fine-grained token, the Git Data API atomic commit flow, base-SHA checks and deploy on push. Use when building or reviewing the approve-and-commit flow."
user-invocable: false
---

# GitHub commits from Netlify Functions

- **Token:** a fine-grained PAT in `GITHUB_TOKEN`, scoped to **this one repository**, with **Contents: read and write** only. No Workflows permission (so `.github/workflows` can't change). Set an expiry and rotate it.
- **Atomic multi-file commit (Git Data API):**
  1. `GET /repos/{o}/{r}/git/ref/heads/{branch}` → head SHA; check it equals the proposal's `base_sha` (otherwise mark the proposal stale).
  2. `GET /git/commits/{sha}` → base tree.
  3. `POST /git/trees` with `base_tree` and the changed files (`mode: "100644"`, `content`); deletions use `sha: null`.
  4. `POST /git/commits` with message, tree and `parents: [head]`.
  5. `PATCH /git/refs/heads/{branch}` with `force: false`.
- The single-file contents API (`PUT /contents/{path}`) needs the file's current `sha`, and calls must be **serial**. Prefer the Git Data API.
- **Only after the owner clicks Approve** (as a `super_admin`, with MFA step-up, ADR 0003). Recheck the path allow-list on the server right before committing.
- The commit message names the agent and proposal ID. The push to `main` triggers the Netlify deploy.
- Headers: `Authorization: Bearer`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version`. Handle 409 and 422 as "stale, re-propose".

Details: `docs/06-agent-console-and-security.md`.
