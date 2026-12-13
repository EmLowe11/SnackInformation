# Redirect URLs and the Site URL

Source: https://supabase.com/docs/guides/auth/redirect-urls (fetched 2026-12-13)

- `redirectTo` (OAuth, magic links, password reset) must match the **allow list**
  on Auth → URL Configuration. Otherwise Supabase falls back to the **Site URL**.
- **Site URL** = the fallback redirect. Change it from `http://localhost:3000`
  to the production URL.
- Wildcards: `*` = any run of non-separator characters (separators are `.` and `/`),
  `**` = anything, `?` = one non-separator character.
  `http://localhost:3000/*` matches `/foo` but not `/foo/bar`; `/**` matches both.
- Supabase recommends **exact paths in production**; `**` is for local dev and previews.
- Netlify guidance from the page: Site URL = the official site URL; extra
  redirect URLs `http://localhost:3000/**` and `https://**--my_org.netlify.app/**`
  (deploy previews).

## For this app (ASSUMPTION until the owner sets the real domain)
| Environment | Entry | Note |
|---|---|---|
| Production | Site URL `https://<site>.netlify.app` (or custom domain) | exact |
| Production | `https://<site>.netlify.app/api/auth/callback` and `/api/auth/confirm` | exact paths |
| Deploy previews (preview project only) | `https://*--<site>.netlify.app/api/auth/*` | single `*`: it can't match `.` or `/`, so the host must be a real preview of our site. The page's `**--` form would also match `https://evil.example/x--<site>.netlify.app/...` |
| Local | `http://localhost:8888/**` | remove when not developing |

A wildcard that is too wide (e.g. `https://**`, or `**` before the site slug)
lets a link send a user's code to an attacker's page. Keep the site slug in
every pattern, prefer `*` over `**`, and use exact URLs in production.
