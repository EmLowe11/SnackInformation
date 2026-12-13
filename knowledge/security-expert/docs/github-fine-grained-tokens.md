# GitHub: fine-grained personal access tokens

Sources (fetched 2026-12):
- https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/managing-your-personal-access-tokens
- Permission needed per endpoint, for example https://docs.github.com/en/rest/git/commits (Create a commit: "Contents" repository permissions, write)

- GitHub has two kinds: fine-grained tokens and tokens (classic). **GitHub
  recommends fine-grained tokens.**
- Advantages: each token is limited to one user or organization, can be
  further limited to specific repositories, and is granted
  specific, fine-grained permissions instead of broad scopes. Organization
  owners can require approval for fine-grained tokens.
- Both kinds are tied to the user who made them and stop working if that user
  loses access to the resource.
- Known gaps of fine-grained tokens (not a problem for us): contributing to
  public repos where you aren't a member, outside-collaborator repos, several
  organizations at once, Packages, and the Checks API.

## Our token

- Resource owner: the owner's account. Repository access: **only this one
  repository**.
- Permissions: **Contents: Read and write**. Nothing else.
- Set an expiration date and a calendar reminder to rotate it.
- Stored only in a Netlify environment variable with **Functions** scope.
  Never in the repo, the browser, logs or prompts.
- If it leaks: revoke it on GitHub at once, make a new one, update the env var,
  redeploy.
