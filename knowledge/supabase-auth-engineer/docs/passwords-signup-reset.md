# Email and password: sign up, log in, log out, reset

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/reference/javascript/auth-signup
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail
- https://supabase.com/docs/reference/javascript/auth-signout
- https://supabase.com/docs/guides/auth/auth-mfa (the `amr` methods)

## Sign up (`signUp({ email, password })`)
- Email auth is enabled by default.
- **Confirm email** (project setting) is on by default: the user must verify the
  address before logging in. With it on, `signUp` returns a `user` and a **null
  `session`**. With it off, both come back.
- After confirming, the user lands on the **Site URL** unless another allowed
  redirect URL is given (see `redirect-urls-and-site-url.md`).
- For an existing confirmed user, Supabase returns an obfuscated fake user
  only when **Confirm email and Confirm phone are both on** ("even when phone
  provider is disabled"). If either is off, the error is `User already
  registered`. **Turn Confirm phone on too**, even though we don't use phone sign-in.
- Two flows: implicit and PKCE. PKCE adds a code (or `token_hash`) exchange step
  on the server and **can't be used when autoconfirm is on**. The PKCE email
  template links to `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=email`,
  and the server calls `verifyOtp({ token_hash, type })`.
- Never take a role from sign-up metadata (`options.data`): it lands in
  `raw_user_meta_data`, which the user can change later (see `row-level-security.md`).

## Log in (`signInWithPassword({ email, password })`)
- The error does **not** say whether the account is missing, the password is
  wrong, or the account only uses social sign-in. Our wording must stay just as vague.

## Log out (`signOut()`)
- **Default scope is `global`**: it signs the user out on every device. Pass
  `{ scope: 'local' }` for "this device only".
- `local`: removes the local session first, then best-effort revokes the refresh
  token. `others`: ends all other sessions, keeps this one.
- Offline with `global`: returns an error and keeps the user signed in; fall back to `local`.
- The **access token stays valid until it expires**; sign-out revokes the
  refresh token only. Keep the JWT expiry short (default 1 hour).

## Forgot password (`resetPasswordForEmail(email, { redirectTo })`)
- Sends a link only; it **doesn't reveal whether the account exists** (no user
  enumeration).
- The link brings the user back to `redirectTo` (must be on the redirect allow
  list). A `PASSWORD_RECOVERY` event fires; then call
  `updateUser({ password })` on a "set new password" page.
- PKCE template: `{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery&next=/account/update-password`.

## Email sending (passwords page, "Email sending")
- Sign-up confirmation and password reset need SMTP. The built-in service is
  for trying things out: **2 emails per hour**, best effort. "Consider
  configuring a custom SMTP server for production." **Set up custom SMTP before
  registration is open**, or real users won't get their links.

## Recovery sign-in and the `amr` claim (MFA page)
- `amr` lists methods most recent first. `otp` = "any one-time password based
  sign in (email code, SMS code, magic link)". PKCE adds `invite`, `magiclink`,
  `email/signup`, `email_change`. A `recovery` method is **not** listed.

## For this app
- PKCE flow, with the token exchange done by a Netlify Function (ADR 0003).
- Keep Confirm email **on**, and Confirm phone **on**. Our sign-up and
  forgot-password routes always say "Check your email", whatever the result,
  and **answer no sooner than a fixed floor** (`answerNoSoonerThan` in
  `examples/supabase-client.mjs`; ASSUMPTION: about 1.5 s, tune on the preview
  project), so response time can't show which emails exist (S8).
- **Minimum password length:** our sign-up and reset routes refuse passwords
  under 12 characters, and the same minimum is set in the Supabase dashboard.
  ASSUMPTION: the dashboard setting's name and default aren't in the saved
  pages; look them up with their source before launch.
- **`/api/auth/confirm`** takes only `type=email` or `type=recovery`, a
  URL-safe `token_hash`, and lands on a fixed page per type (`/` or
  `/reset-password`); the request's `next` is ignored (`parseConfirmLink`,
  tested in `examples/client-key-check.mjs`).
- **`/api/auth/reset`** (set new password) needs: the newest sign-in method is
  `otp` (ignoring a TOTP entry right after it) and no older than 10 minutes;
  plus `aal2` if the user has a verified factor; plus the live user check.
  Otherwise 403 `reauth_required`. ASSUMPTION: a PKCE recovery link is stamped
  `otp`. If the preview project shows another value (for example `recovery`),
  add exactly that value to `RESET_METHODS` in `function-guard.mjs`, with a test.
- **Concern with acting on a GET** (ADR 0003 §4 now adopts the fix below): (1) Mail scanners that open links can use up the one-time
  token before the person clicks. (2) Login CSRF: someone can mail a victim a
  link holding the sender's own token hash, and the victim's browser is then
  signed in to the sender's account. Suggested fix: the GET only shows a small
  same-origin page with a **Continue** button that POSTs (Origin checked) to
  verify, and the app always shows which email is signed in. PKCE Google
  sign-in isn't open to (2): the verifier cookie ties the code to the
  browser that started it.
- **Supabase rate limits see Netlify's IPs (N18).** Every Auth call comes from a
  Netlify Function, so any per-IP limit on Supabase's side counts all our users
  together, and one abuser could use up the limit for the owner. ASSUMPTION:
  the saved pages don't describe Supabase Auth's rate limits or whether it
  trusts a forwarded client IP; don't rely on either. Our own per-IP limits
  (`config.rateLimit` on each auth route) are the real control. Look up the
  rate-limits page before launch.
