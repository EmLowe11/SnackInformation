# JWTs, signing keys, getClaims vs getUser

Sources (fetched 2026-12-13):
- https://supabase.com/docs/guides/auth/jwts
- https://supabase.com/docs/guides/auth/signing-keys
- https://supabase.com/docs/reference/javascript/auth-getclaims
- https://supabase.com/docs/reference/javascript/auth-getuser

## The access token
- Header: `alg` is `HS256`, `ES256` or `RS256`, plus `kid`.
- Claims: `iss` = `https://<project-ref>.supabase.co/auth/v1`; `exp`; `sub` =
  user ID; `role` = the **Postgres** role (`authenticated`), not our app role;
  `session_id`; `aal` and `amr` for MFA (see `mfa.md`).
- `aud`: ASSUMPTION: user access tokens carry `aud: "authenticated"`. The JWT
  claims reference page (https://supabase.com/docs/guides/auth/jwt-fields) was
  not in the saved set. Confirm before launch, then keep the audience check.

## Signing keys
- **ES256 (P-256) recommended**; RS256 supported; **HS256 shared secret "not
  recommended for production"**. The legacy JWT secret is also HS256.
- Asymmetric public keys are published at
  `GET https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json`
  (empty if only a shared secret is used). Supabase edge caches it 10 minutes,
  client libraries may cache 10 more, so allow about 20 minutes after creating
  or rotating keys. Don't cache longer yourself.
- Key states: standby → in use → previously used → revoked. Rotate at least
  once a year; revoke the old key after its tokens have expired.

## Verifying on our server (Netlify Functions)
- Official pattern with `jose`:
  `jwtVerify(jwt, createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`)))`.
- **We add**: `algorithms: ['ES256']` (stops `none` and HS256 swaps),
  `issuer: `${SUPABASE_URL}/auth/v1``, `audience: 'authenticated'`, and a
  required `sub`. Tested in `examples/function-guard.mjs`.
- `getClaims()` (supabase-js) verifies against the JWKS locally with WebCrypto
  and checks `exp`. It falls back to a network `getUser()` for HS256 tokens or
  when WebCrypto is missing. In supabase-js 2.120.0 (read from the installed
  package) it does **not** check `iss` or `aud`. That's why the guard uses `jose` with explicit options.
- `getUser(jwt)` always calls the Auth server, so the answer is authentic, but
  slower. Use it for **Approve** (the most sensitive action) as a second check.
  `getSession()` is "insecure on the server": never trust it in a function.
- An access token **can't be revoked** before `exp`. Keep expiry at 1 hour.
