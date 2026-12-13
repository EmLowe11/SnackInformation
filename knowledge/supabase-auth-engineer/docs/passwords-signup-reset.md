# Email and password: sign up, log in, log out, reset

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/auth/passwords
- https://supabase.com/docs/reference/javascript/auth-signup
- https://supabase.com/docs/reference/javascript/auth-signinwithpassword
- https://supabase.com/docs/reference/javascript/auth-resetpasswordforemail
- https://supabase.com/docs/reference/javascript/auth-signout

## Sign up (`signUp({ email, password })`)
- Email auth is enabled by default.
- **Confirm email** (project setting) is on by default: the user must verify the
  address before logging in. With it on, `signUp` returns a `user` and a **null
  `session`**. With it off, both come back.
- After confirming, the user lands on the **Site URL** unless another allowed
  redirect URL is given (see `redirect-urls-and-site-url.md`).
- For an existing confirmed user, Supabase may return an obfuscated fake user
  (when Confirm email and Confirm phone are both on) instead of an error, to
  hide which emails have accounts. Otherwise the error is `User already registered`.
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

## For this app
- PKCE flow, with the token exchange done by a Netlify Function (ADR 0003).
- Keep Confirm email **on**. Our sign-up page always says "Check your email",
  whatever the result, so it can't be used to test which emails exist.
