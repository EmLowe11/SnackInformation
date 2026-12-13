# Column privileges and role-based access (RBAC)

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/database/postgres/column-level-security
- https://supabase.com/docs/guides/api/custom-claims-and-role-based-access-control-rbac

## Column privileges
- RLS limits **rows**, not columns. An update-own policy lets the owner change
  **every** column of their row, including `role`.
- Fix: `revoke update on table public.profiles from authenticated;` then
  `grant update (display_name) on table public.profiles to authenticated;`.
- If a role has both a table-level and a column-level privilege, revoking the
  column one leaves the table one in force. Revoke the table-level grant first.
- Supabase calls this "advanced" and prefers RLS plus a dedicated roles table.
  A role column is safe only when the column privilege and a guard trigger both
  stop changes. We use both.

## RBAC with custom claims (option we did **not** take)
- The official guide stores roles in `public.user_roles` with RLS on and no
  client policies, and copies the role into the JWT with a **Custom Access Token
  Hook** (`custom_access_token_hook(event jsonb)`, granted to
  `supabase_auth_admin` only). An `authorize()` security definer function reads
  `auth.jwt() ->> 'user_role'` inside policies.
- Claims change only when a **new token** is issued (`refreshSession()`), so a
  removed role lingers up to the JWT expiry.
- **Why we didn't use it (ADR 0003):** the owner asked for a `profiles.role`
  column, and our functions read the role from `profiles` on every request
  (with the user's own token under RLS), so a demotion takes effect at once.
  The hook is a later option if the per-request lookup gets slow.
