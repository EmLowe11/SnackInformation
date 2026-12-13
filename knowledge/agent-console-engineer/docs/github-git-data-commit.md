# GitHub REST: one commit through the Git Data API

Sources (fetched 2026-12):
- Git trees: https://docs.github.com/en/rest/git/trees
- Git references: https://docs.github.com/en/rest/git/refs
- Git commits: https://docs.github.com/en/rest/git/commits
- Fine-grained tokens: https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens

Headers on every call: `Accept: application/vnd.github+json`,
`Authorization: Bearer <token>`, `X-GitHub-Api-Version: 2026-03-10`.

## The five calls

1. **Get the branch ref:** `GET /repos/{owner}/{repo}/git/ref/heads/main`.
   `:ref` must be `heads/<branch>` (or `tags/<tag>`). 404 if it doesn't exist.
   Returns `object.sha`, the head commit.
2. **Get that commit:** `GET /repos/{owner}/{repo}/git/commits/{sha}` → its
   `tree.sha`.
3. **Create a tree:** `POST /repos/{owner}/{repo}/git/trees` with
   `base_tree` = that tree SHA and `tree[]` entries:
   `{ path, mode: "100644", type: "blob", content }`.
   - Use `content` **or** `sha` in an entry, not both (that's an error).
   - `sha: null` deletes the file at `path`.
   - Without `base_tree`, files not listed are deleted.
4. **Create a commit:** `POST /repos/{owner}/{repo}/git/commits` with
   `message` and `tree` (both required) and `parents: [headSha]` (an array of
   one SHA for a normal commit; empty or missing makes a root commit). `author`
   defaults to the token's user and the current date. Returns 201.
5. **Move the branch:** `PATCH /repos/{owner}/{repo}/git/refs/heads/main` with
   `{ sha: newCommitSha, force: false }`. `force` defaults to `false`, which
   makes sure the update is a fast-forward so you're "not overwriting work".

Status codes to handle: `409` Conflict, `422` Validation failed (for example
not a fast-forward because someone else pushed), `404`.

## Stale proposals

Store the head SHA when the owner opens a proposal. At approve time, if the
ref's SHA has changed and any proposed path changed in between, stop and ask
the owner to refresh. The `force: false` update is the last safety net.

## Token

A fine-grained personal access token limited to **only this repository**, with
repository permission **Contents: write**. "Create a commit" requires
"Contents" repository permissions (write); "Get a commit object" needs read.
Set an expiration. Keep it in a Netlify environment variable
with Functions scope only.
