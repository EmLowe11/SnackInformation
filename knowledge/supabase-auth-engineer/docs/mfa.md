# Multi-factor authentication (MFA) and step-up

Source: https://supabase.com/docs/guides/auth/auth-mfa (fetched 2026-12-13)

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

## For this app (ADR 0003)
- The super_admin enrolls TOTP. ASSUMPTION until the owner confirms (Q23).
- **Approve** requires `aal === 'aal2'` and a `totp` entry in `amr` no older
  than 5 minutes (the step-up). Otherwise the function answers 403
  `step_up_required` and the UI asks for a fresh code.
