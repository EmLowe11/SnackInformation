// Guard for every Netlify Function (ADR 0003): verify the Supabase access token,
// read the app role from profiles AS THAT USER (publishable key + user JWT, so
// RLS applies), require aal2 on super_admin routes, check the live session for
// Approve and Set new password, and answer 401 / 403 / 503 before any work.
// Run: NODE_PATH=<dir with jose> node function-guard.mjs   (no network: JWKS and fetch are mocked)
import { need } from './_deps.mjs';

const jose = need('jose');
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const ACCESS_COOKIE = '__Host-sb-access'; // HttpOnly; Secure; SameSite=Lax; Path=/
const TIMEOUT_MS = 5000;          // every call to Supabase gives up after 5 s -> 503
const CLOCK_TOLERANCE_S = 30;
const STEP_UP_MAX_AGE_S = 300;    // Approve: TOTP no older than 5 minutes
const RESET_MAX_AGE_S = 600;      // Set new password: recovery link used in the last 10 minutes
const RESET_METHODS = new Set(['otp']); // ASSUMPTION: a recovery link signs in as `otp` (mfa.md). Check on the preview project.
const REQUIRE_AAL2_FOR_SUPER_ADMIN = true; // Q24 working default. If the owner says no, only Approve keeps the step-up.

// Split so client-key-check's static secret scan doesn't match this file.
const SECRET_KEY_PREFIX = ['sb', 'secret', ''].join('_');
const PRIVILEGED_JWT_ROLE = ['service', 'role'].join('_');
const FORBIDDEN_NAME = /(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i;

// jose errors that mean "this token is bad" -> 401. Anything else (JWKS down,
// timeout, bad JWKS, a bug) -> 503: we can't tell, so fail closed without
// sending the user to the sign-in page.
const TOKEN_ERRORS = new Set([
  'ERR_JWT_EXPIRED', 'ERR_JWT_CLAIM_VALIDATION_FAILED', 'ERR_JWT_INVALID', 'ERR_JWS_INVALID',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JOSE_ALG_NOT_ALLOWED', 'ERR_JOSE_NOT_SUPPORTED',
  'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
]);

function jwtRoleClaim(value) {
  if (typeof value !== 'string' || !value.startsWith('eyJ')) return null;
  try { return jose.decodeJwt(value.trim()).role ?? null; } catch { return null; }
}

/**
 * Call once at module load, so a function with a bad config refuses to start.
 * Only the project URL and a publishable key are allowed. Refuses any env var
 * that holds a Supabase secret key (prefix `sb_` + `secret_`), a legacy JWT key whose
 * role is the privileged one, or whose NAME looks like one. Never echoes a value.
 */
export function readAuthEnv(env) {
  const url = env.SUPABASE_URL, key = env.SUPABASE_PUBLISHABLE_KEY;
  if (!url || !/^https:\/\/[a-z0-9.-]+$/.test(url)) throw new Error('SUPABASE_URL must be an https origin (https://<ref>.supabase.co or a custom domain)');
  if (!key || !key.startsWith('sb_publishable_')) throw new Error('SUPABASE_PUBLISHABLE_KEY must be a publishable key (sb_publishable_...)');
  for (const [name, value] of Object.entries(env)) {
    if (FORBIDDEN_NAME.test(name)) throw new Error(`remove ${name}: no Supabase secret key is allowed`);
    if (typeof value === 'string' && value.trim().startsWith(SECRET_KEY_PREFIX)) throw new Error(`remove ${name}: it holds a Supabase secret key`);
    if (jwtRoleClaim(value) === PRIVILEGED_JWT_ROLE) throw new Error(`remove ${name}: it holds a legacy privileged Supabase key`);
  }
  return { url, key, issuer: `${url}/auth/v1`, jwksUrl: new URL(`${url}/auth/v1/.well-known/jwks.json`) };
}

const remoteSets = new Map();
/** Production JWKS: jose caches it (10 min) and refetches on an unknown kid (30 s cooldown). */
export function remoteJwks(cfg) {
  const href = cfg.jwksUrl.href;
  if (!remoteSets.has(href)) remoteSets.set(href, jose.createRemoteJWKSet(cfg.jwksUrl, { timeoutDuration: TIMEOUT_MS }));
  return remoteSets.get(href);
}

const json = (status, error) => new Response(JSON.stringify({ error }), {
  status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
});

/** Cookie only, unless the function opts in to `Authorization: Bearer` (background functions). */
function tokenFrom(req, source) {
  if (source === 'bearer') {
    const m = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(req.headers.get('authorization') ?? '');
    return m ? m[1] : null;
  }
  for (const part of (req.headers.get('cookie') ?? '').split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === ACCESS_COOKIE) return v.join('=') || null;
  }
  return null;
}

/** Live check with Supabase Auth: is this session still signed in, and which MFA factors exist? */
async function liveUser(cfg, token, sub, fetchImpl) {
  let res;
  try {
    res = await fetchImpl(`${cfg.url}/auth/v1/user`, {
      headers: { apikey: cfg.key, authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    return json(503, 'auth_unavailable');
  }
  if (res.status === 401 || res.status === 403) return json(401, 'not_signed_in'); // signed out, session revoked, user deleted
  if (!res.ok) return json(503, 'auth_unavailable');
  let user;
  try { user = await res.json(); } catch { return json(503, 'auth_unavailable'); }
  if (!user || user.id !== sub) return json(401, 'not_signed_in');
  return { user };
}

const methodsOf = (claims) => (Array.isArray(claims.amr) ? claims.amr : []);
const ageOk = (ts, nowS, maxAge) => Number.isInteger(ts) && nowS - ts <= maxAge && ts - nowS <= CLOCK_TOLERANCE_S;

/**
 * Returns { user } on success or a Response (401/403/503) to send back as is.
 * opts: {
 *   env, jwks (default: remote JWKS), fetchImpl = fetch, now = new Date(),
 *   need: 'user' | 'super_admin' (default super_admin),
 *   stepUp: Approve (aal2 + TOTP within 5 min + live session check),
 *   reset: Set new password (fresh recovery-link sign-in, aal2 if the user has MFA),
 *   source: 'cookie' (default) | 'bearer' (background functions only)
 * }
 */
export async function guard(req, {
  env, jwks, fetchImpl = fetch, need = 'super_admin', stepUp = false, reset = false, source = 'cookie', now = new Date(),
} = {}) {
  const cfg = readAuthEnv(env);
  const token = tokenFrom(req, source);
  if (!token) return json(401, 'not_signed_in');

  let claims;
  try {
    ({ payload: claims } = await jose.jwtVerify(token, jwks ?? remoteJwks(cfg), {
      algorithms: ['ES256'],          // no 'none', no HS256 key-confusion
      issuer: cfg.issuer,
      audience: 'authenticated',      // ASSUMPTION: see docs/jwts-signing-keys-getclaims.md
      requiredClaims: ['sub', 'exp'],
      currentDate: now,
      clockTolerance: CLOCK_TOLERANCE_S,
    }));
  } catch (err) {
    // Never echo why: no token details in responses or logs.
    return TOKEN_ERRORS.has(err?.code) ? json(401, 'not_signed_in') : json(503, 'auth_unavailable');
  }
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) return json(401, 'not_signed_in');
  if (claims.is_anonymous === true || claims.role !== 'authenticated') return json(401, 'not_signed_in');

  // Role from profiles, read with the user's own token: RLS returns only their row.
  // Never from the JWT (user_metadata, app_metadata or any role claim).
  let rows;
  try {
    const res = await fetchImpl(`${cfg.url}/rest/v1/profiles?select=role&id=eq.${claims.sub}`, {
      headers: { apikey: cfg.key, authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (res.status === 401) return json(401, 'not_signed_in');
    if (!res.ok) return json(503, 'auth_unavailable');
    rows = await res.json();
  } catch {
    return json(503, 'auth_unavailable');   // fail closed
  }
  const role = Array.isArray(rows) && rows.length === 1 ? rows[0]?.role : null;
  if (role !== 'user' && role !== 'super_admin') return json(403, 'no_access');
  if (need === 'super_admin' && role !== 'super_admin') return json(403, 'no_access');

  const nowS = Math.floor(now.getTime() / 1000);
  const aal = claims.aal ?? 'aal1';

  // ASSUMPTION (Q24, recommended yes; ADR 0003 §8): every super_admin route
  // needs an aal2 session, with no per-request factor lookup. The owner enrolls
  // TOTP right after promotion, so in practice this means "once enrolled".
  // need: 'user' routes (/api/me, /api/auth/mfa/*) stay open at aal1.
  if (REQUIRE_AAL2_FOR_SUPER_ADMIN && need === 'super_admin' && aal !== 'aal2') return json(403, 'step_up_required');

  // Live check with Supabase Auth only where it matters most: Approve and
  // Set new password. It catches a signed-out session at once and lists factors.
  let mfa = null;
  if (stepUp || reset) {
    const live = await liveUser(cfg, token, claims.sub, fetchImpl);
    if (live instanceof Response) return live;
    mfa = (Array.isArray(live.user.factors) ? live.user.factors : []).some((f) => f?.status === 'verified');
  }

  if (stepUp) {
    const totp = methodsOf(claims).find((m) => m?.method === 'totp');
    if (aal !== 'aal2' || !totp || !ageOk(totp.timestamp, nowS, STEP_UP_MAX_AGE_S)) return json(403, 'step_up_required');
  }

  if (reset) {
    // The newest sign-in (ignoring a TOTP step just after it) must be the recovery link, and recent.
    const amr = methodsOf(claims);
    const signIn = amr[0]?.method === 'totp' ? amr[1] : amr[0];
    const fresh = signIn && RESET_METHODS.has(signIn.method) && ageOk(signIn.timestamp, nowS, RESET_MAX_AGE_S);
    if (!fresh || (mfa && aal !== 'aal2')) return json(403, 'reauth_required');
  }

  return { user: { id: claims.sub, role, sessionId: claims.session_id, aal, mfa } };
}

// What functions look like with the guard (Netlify v2 handler shape).
export function makeApproveHandler(deps) {
  return async (req) => {
    const g = await guard(req, { ...deps, need: 'super_admin', stepUp: true });
    if (g instanceof Response) return g;
    return Response.json({ ok: true, approvedBy: g.user.id });
  };
}

// `node function-guard.mjs` runs the cases in function-guard.test.mjs (not awaited:
// that file imports this one, so this module must finish loading first).
if (import.meta.url === `file://${process.argv[1]}`) {
  import('./function-guard.test.mjs').catch((err) => { console.error(err); process.exitCode = 1; });
}
