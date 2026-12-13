# Flow spec: log in, sign up, reset password (Supabase Auth, ADR 0003)

Goal: the owner gets in with one thumb, on a phone, in a store aisle. Strangers
who register see a clear "no access" screen instead of a broken app.
Wording: `docs/09-copy-strings.md` (`auth.*` keys).

## Screens (no tab bar until signed in)

| Screen | Contents, top to bottom | Primary action (bottom, thumb reach) |
|---|---|---|
| Log in | Email, Password (show/hide), "Forgot password?" link, divider, **Continue with Google** | Log in |
| Sign up | Email, Password with hint, Google button | Create account |
| Check your email | Short note with the email shown, "Open mail app" not offered (no reliable link on iOS) | Back to log in |
| Forgot password | Email | Send reset link |
| Set new password | New password (show/hide) | Save new password |
| No access (role `user`) | Title, one line, Log out | Log out |
| MFA code (Approve) | 6-digit field, `autocomplete="one-time-code"`, numeric keypad | Approve |

## Flows

1. **Email login:** Log in → (success) app opens on the last tab. Error: one
   message under the form (`auth.error.login`), focus moves to it, fields kept.
2. **Google:** tap Continue with Google → Google → back to `/` signed in.
   Cancel or error → Log in with `auth.error.google`.
3. **Sign up:** Sign up → Check your email → tap the email link → signed in →
   the owner (`super_admin`) sees the app; anyone else sees No access.
4. **Forgot:** Forgot password → same "sent" answer every time → email link →
   Set new password → signed in.
5. **Session ends** (logged out elsewhere, refresh failed): one banner
   `auth.session_expired`, then Log in; return to the same screen after.
6. **Approve:** if MFA isn't set up, the Approve sheet leads to MFA setup
   first; then the 6-digit prompt every time (5-minute window).

## Rules applied
- Inputs: `type="email"` with `autocomplete="email"`, password with
  `autocomplete="current-password"` (log in) or `"new-password"` (sign up,
  reset), so iCloud Keychain and Google Password Manager fill them.
- 44×44 pt targets, labels above fields (not placeholders only), errors in
  words and with an icon, announced to VoiceOver (live region).
- Google button follows Google's button branding when Sable designs it; same
  size as the main button, never more prominent than email login.
- No account enumeration in any state (ADR 0003 §9).
