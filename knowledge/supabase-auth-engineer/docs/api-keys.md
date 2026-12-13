# API keys: publishable vs secret

Source: https://supabase.com/docs/guides/getting-started/api-keys (fetched 2026-12-13)

| Key | Format | Postgres role | Where |
|---|---|---|---|
| Publishable | `sb_publishable_...` | `anon`, or `authenticated` when a user JWT is sent | Anything shipped: browser, app, scripts. Safe to expose. |
| Secret | `sb_secret_...` | `service_role` (**BYPASSRLS**) | Only trusted servers. A leak exposes all data. |
| `anon` (legacy JWT, `eyJ...`) | | `anon` | Legacy publishable |
| `service_role` (legacy JWT) | | `service_role` | Legacy secret |

- Supabase is deprecating `anon` and `service_role` keys in early 2027. Use the new keys.
- A key identifies the **app**, not the user. Supabase Auth identifies the user.
- The publishable key does **not** protect against reverse engineering, the
  network inspector, CSRF, XSS, phishing or man-in-the-middle. Protection comes
  from **RLS on every table** and regular policy review.
- A secret key returns 401 when used from a browser (User-Agent check). A
  project needs no secret key if nothing uses it.
- A secret key bypasses RLS only when the request carries **no** user token;
  with a user token, that user's policies apply (RLS page).

## For this app (owner decision D7)
- Only `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` exist, as Netlify env vars
  (Functions scope). **No secret key and no `service_role` key anywhere.**
- Functions talk to Supabase **as the signed-in user** (publishable key + the
  user's JWT), so RLS always applies.
- The owner's admin work (making someone `super_admin`) happens in the Supabase
  dashboard SQL editor, not through the app.
- Placeholder for docs and tests: `sb_publishable_EXAMPLE`. Never paste a real key.
- **The guard refuses to start** (`readAuthEnv`, call it at module load) if
  `SUPABASE_PUBLISHABLE_KEY` isn't `sb_publishable_...`, or if **any** env var
  has a value starting `sb_secret_`, a legacy JWT value (`eyJ...`) whose payload
  `role` is `service_role`, or a name matching `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i`
  (S7). The error names the variable, never its value. The name rule is broad
  on purpose (a false alarm stops a deploy; a missed key would bypass RLS).
