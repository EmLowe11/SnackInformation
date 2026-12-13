# Multi-factor authentication (MFA) and step-up

Sources: https://supabase.com/docs/guides/auth/auth-mfa (fetched 2026-12-13);
supabase-js 2.120.0 installed package (`auth-js` `GoTrueClient._listFactors`), read 2026-12-13

- Factors: **TOTP** (authenticator app) and phone. Flows: enroll, unenroll,
  challenge and verify, list factors.
- Assurance level in the JWT `aal` claim: `aal1` = normal sign-in (password,
  OAuth, OTP); `aal2` = a second factor was verified. No `aal` claim means `aal1`.
- `amr` claim: list of methods, **most recent first**, each with `method`
  (`password`, `oauth`, `otp`, `totp`, ...) and `timestamp` (seconds).
- Adding MFA to the UI doesn't enforce anything; the server (or RLS) must check
  `aal`. For APIs outside Supabase: verify the JWT with a library, read `aal`,
  and ask the user to finish MFA instead of logging them out.
- Unenrolling lowers `aal2` to `aal1` only after a refresh.
- Browser helper: `supabase.auth.mfa.getAuthenticatorAssuranceLevel()`.
- "Users that have enrolled MFA ... expect" the app to require it: the page's
  "enforce only for users that have opted in" pattern accepts only `aal2` when
  the user has at least one **verified** factor. "Only `verified` factors
  should be acted upon."
- Which factors a user has: the page points APIs at a factors endpoint;
  supabase-js `listFactors()` simply calls `GET /auth/v1/user` and reads
  `user.factors` where `status === 'verified'`. **We do the same where we need
  it** (Set new password; the call also proves the session is still signed in).
- The dashboard controls the Enrollment API and the Challenge/Verify APIs per
  factor; "`Verification Disabled` will disable both the challenge API and the
  verification API". ASSUMPTION: the exact label for "enrollment off,
  verification on" isn't in the saved page; check it in the dashboard.
- Unenrolling needs an `aal2` session (page: "users can only unenroll a factor
  after ... obtaining an `aal2` JWT claim").

## For this app (ADR 0003)
- The super_admin enrolls TOTP right after being promoted, and then TOTP
  **enrollment is turned off** in the dashboard (verification stays on), so
  someone holding only the password can't add a factor of their own. To
  replace a lost phone, the owner turns enrollment on, enrolls, and turns it
  off again. ASSUMPTION until the owner confirms (Q23).
- **Every `super_admin` route** (Q24, ASSUMPTION: yes, recommended; ADR 0003
  §8): the session must be `aal2`, otherwise 403 `step_up_required` and the UI
  asks for the code. We don't look up factors per request: the owner enrolls
  TOTP right after promotion, so in practice this is "once enrolled" without an
  extra Supabase call. Routes open to any signed-in user (`/api/me`,
  `/api/auth/mfa/*`) still work at `aal1`, so the owner can reach the code prompt.
  Departure from Vera's wording ("once a factor is verified"): this is
  stricter, never looser.
- **Approve** also requires a `totp` entry in `amr` no older than 5 minutes and
  not more than 30 s in the future, with an integer timestamp, plus the live
  `GET /auth/v1/user` check (the step-up). Otherwise 403 `step_up_required`
  (401 if the session was signed out).
- **Set new password** (`/api/auth/reset`): if the user has a verified factor,
  the session must be `aal2` too (`passwords-signup-reset.md`).
- Tested in `examples/function-guard.test.mjs`.
