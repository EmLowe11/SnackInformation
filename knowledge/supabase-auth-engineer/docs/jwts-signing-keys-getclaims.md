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
  `issuer: `${SUPABASE_URL}/auth/v1``, `audience: 'authenticated'`,
  `requiredClaims: ['sub', 'exp']`, a UUID `sub`, the Postgres `role` claim must
  be `authenticated`, and `is_anonymous === true` is refused (N12; we don't use
  anonymous sign-ins, so such a token means a setting changed).
- **401 vs 503** (N11): only jose's token errors (`ERR_JWT_*`, `ERR_JWS_*`,
  `ERR_JOSE_ALG_NOT_ALLOWED`, `ERR_JOSE_NOT_SUPPORTED`, `ERR_JWKS_NO_MATCHING_KEY`,
  `ERR_JWKS_MULTIPLE_MATCHING_KEYS`) mean 401. A JWKS outage, timeout, bad
  JWKS or any other error is **503**: we can't tell, so fail closed without
  sending the owner to the sign-in page. Error codes read from the installed
  jose 6.3.1 (`dist/webapi/util/errors.js`, `jwks/remote.js`): a non-200 JWKS
  answer throws a generic `JOSEError`, a timeout `ERR_JWKS_TIMEOUT`.
- jose's remote JWKS times out after 5 s by default, caches 10 minutes, and
  refetches on an unknown `kid` at most every 30 s. Our Supabase calls (role
  read, live user check) also use `AbortSignal.timeout(5000)`.
- **Where the token comes from** (N13): the `__Host-sb-access` cookie only.
  `Authorization: Bearer` is accepted only by functions that opt in
  (`source: 'bearer'`, background functions called by our own sync function),
  and those read only the header.
- `getClaims()` (supabase-js) verifies against the JWKS locally with WebCrypto
  and checks `exp`. It falls back to a network `getUser()` for HS256 tokens or
  when WebCrypto is missing. In supabase-js 2.120.0 (read from the installed
  package) it does **not** check `iss` or `aud`. That's why the guard uses `jose` with explicit options.
- `getUser(jwt)` = `GET ${SUPABASE_URL}/auth/v1/user` with `apikey` and the
  user's Bearer token. It always asks the Auth server, so the answer is
  authentic, and it fails for a signed-out session. **We call it for Approve
  and Set new password** (S6): 401/403 → 401, anything else → 503, and the
  returned `id` must equal `sub`. The same answer lists the user's MFA
  `factors` (`mfa.md`). Other routes skip it (ADR 0003 §8: no extra Supabase
  call on every request).
  `getSession()` is "insecure on the server": never trust it in a function.
- An access token **can't be revoked** before `exp`. Keep expiry at 1 hour.
- Tests: `examples/function-guard.test.mjs` (79 cases).
- Every `super_admin` route also needs `aal2` (Q24 working default, `mfa.md`).
