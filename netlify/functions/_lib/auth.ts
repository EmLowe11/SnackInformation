// The guard every Netlify Function runs before any work (ADR 0003 §5, §8).
// Ported from knowledge/supabase-auth-engineer/examples/function-guard.mjs,
// plus N26 (nosniff on every guard error) and N29 (Approve verifies the TOTP
// code sent with that request).
//
// 1. Token from the __Host-sb-access cookie (Bearer only when source: 'bearer').
// 2. jose against the project JWKS: ES256 only, issuer, audience
//    'authenticated', sub + exp required, UUID sub, Postgres role
//    'authenticated', not anonymous. Bad token -> 401; JWKS trouble -> 503.
// 3. Role from public.profiles read WITH THE USER'S OWN TOKEN (RLS). Never from
//    the JWT, user_metadata or app_metadata. No row / unknown role -> 403.
// 4. super_admin routes need aal2 (Q24 working default) -> else 403 step_up_required.
// 5. Approve (stepUp): live session check, then the request's `totp` code is
//    challenged and verified with Supabase for this request only (N29); the
//    token Supabase returns must be aal2 with a fresh TOTP. New cookies are set.
// 6. Set new password (reset): fresh recovery-link sign-in, aal2 if MFA.
// Owner: Nora.
import * as jose from 'jose';
import type { Context } from '@netlify/functions';
import { assertNoSupabaseSecrets, readAuthEnv, type EnvLike } from './env.ts';
import { upstreamBase } from './upstream.ts';
import { COOKIES, CookieJar, checkOrigin, problem, readCookie, readJson, setSessionCookies, withCookies } from './http.ts';
import { authRequest, asSession, verifiedTotp, SUPABASE_TIMEOUT_MS, type FetchLike, type SupabaseTarget } from './supabase.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CLOCK_TOLERANCE_S = 30;
const STEP_UP_MAX_AGE_S = 300;    // Approve: the TOTP Supabase just stamped must be within 5 minutes
const RESET_MAX_AGE_S = 600;      // Set new password: recovery link used in the last 10 minutes
const RESET_METHODS = new Set(['otp']); // ASSUMPTION: a recovery link signs in as `otp` (mfa.md). Check on the preview project.
const REQUIRE_AAL2_FOR_SUPER_ADMIN = true; // Q24 working default. If the owner says no, only Approve keeps the step-up.
const TOTP_CODE = /^\d{6}$/;

// jose errors that mean "this token is bad" -> 401. Anything else (JWKS down,
// timeout, bad JWKS, a bug) -> 503: fail closed without a sign-in loop.
const TOKEN_ERRORS = new Set([
  'ERR_JWT_EXPIRED', 'ERR_JWT_CLAIM_VALIDATION_FAILED', 'ERR_JWT_INVALID', 'ERR_JWS_INVALID',
  'ERR_JWS_SIGNATURE_VERIFICATION_FAILED', 'ERR_JOSE_ALG_NOT_ALLOWED', 'ERR_JOSE_NOT_SUPPORTED',
  'ERR_JWKS_NO_MATCHING_KEY', 'ERR_JWKS_MULTIPLE_MATCHING_KEYS',
]);

export type Need = 'user' | 'super_admin';
export type Role = 'user' | 'super_admin';

export interface GuardOptions {
  /** Role the route needs. Default `super_admin`. */
  need?: Need;
  /** Approve: verify the `totp` code in the JSON body for this request (N29). Implies the live check. */
  stepUp?: boolean;
  /** Set new password: fresh recovery-link sign-in, aal2 if the user has MFA. Implies the live check. */
  reset?: boolean;
  /** `cookie` (default) or `bearer` (background functions only, ADR 0003 §5). */
  source?: 'cookie' | 'bearer';
  /** Ask Supabase Auth whether the session is still signed in (and list factors). */
  live?: boolean;
}

/** Test seams. Production passes none of these. */
export interface GuardDeps {
  env?: EnvLike;
  jwks?: jose.JWTVerifyGetKey;
  fetchImpl?: FetchLike;
  now?: Date;
}

export interface GuardUser {
  /** Verified JWT `sub`: use it for per-user keys (usage quotas). */
  id: string;
  role: Role;
  sessionId: string | null;
  aal: 'aal1' | 'aal2';
  /** Has a verified TOTP factor. Known only after a live check, else null. */
  mfa: boolean | null;
  /** From the live check only (for /api/me); null otherwise. */
  email: string | null;
  /** The (possibly step-up renewed) access token, for forwarding to a background function. Never log it. */
  accessToken: string;
}

export interface GuardResult {
  user: GuardUser;
  /** Set-Cookie values to add to the response (after an Approve step-up). `guarded()` adds them. */
  setCookies: string[];
}

const remoteSets = new Map<string, jose.JWTVerifyGetKey>();
/** Production JWKS: jose caches it (10 min) and refetches on an unknown kid (30 s cooldown). */
function remoteJwks(base: string): jose.JWTVerifyGetKey {
  const href = `${base}/auth/v1/.well-known/jwks.json`;
  let set = remoteSets.get(href);
  if (!set) {
    set = jose.createRemoteJWKSet(new URL(href), { timeoutDuration: SUPABASE_TIMEOUT_MS });
    remoteSets.set(href, set);
  }
  return set;
}

const unauthorized = () => problem(401, 'not_signed_in');
const unavailable = () => problem(503, 'auth_unavailable');

function tokenFrom(req: Request, source: 'cookie' | 'bearer'): string | null {
  if (source === 'bearer') {
    const m = /^Bearer ([A-Za-z0-9._-]+)$/i.exec(req.headers.get('authorization') ?? '');
    return m ? m[1]! : null;
  }
  return readCookie(req, COOKIES.access.name);
}

type Claims = jose.JWTPayload & {
  role?: unknown; aal?: unknown; amr?: unknown; session_id?: unknown; is_anonymous?: unknown;
};

/** Verify a Supabase access token. Returns the claims or a 401/503 Response. */
async function verifyToken(token: string, base: string, jwks: jose.JWTVerifyGetKey, now: Date): Promise<Claims | Response> {
  let claims: Claims;
  try {
    ({ payload: claims } = await jose.jwtVerify(token, jwks, {
      algorithms: ['ES256'],          // no 'none', no HS256 key confusion
      issuer: `${base}/auth/v1`,
      audience: 'authenticated',      // ASSUMPTION: see docs/jwts-signing-keys-getclaims.md
      requiredClaims: ['sub', 'exp'],
      currentDate: now,
      clockTolerance: CLOCK_TOLERANCE_S,
    }));
  } catch (err) {
    // Never echo why: no token details in responses or logs.
    const code = (err as { code?: unknown } | null)?.code;
    return typeof code === 'string' && TOKEN_ERRORS.has(code) ? unauthorized() : unavailable();
  }
  if (typeof claims.sub !== 'string' || !UUID.test(claims.sub)) return unauthorized();
  if (claims.is_anonymous === true || claims.role !== 'authenticated') return unauthorized();
  return claims;
}

/** Live check with Supabase Auth: still signed in? Which factors? */
async function liveUser(target: SupabaseTarget, token: string, sub: string, fetchImpl: FetchLike): Promise<Record<string, unknown> | Response> {
  const r = await authRequest(target, '/user', { token, fetchImpl });
  if (r.status === 401 || r.status === 403) return unauthorized(); // signed out, session revoked, user deleted
  if (r.status !== 200 || !r.data || typeof r.data !== 'object') return unavailable();
  const user = r.data as Record<string, unknown>;
  if (user.id !== sub) return unauthorized();
  return user;
}

type AmrEntry = { method?: unknown; timestamp?: unknown };
const methodsOf = (claims: Claims): AmrEntry[] => (Array.isArray(claims.amr) ? (claims.amr as AmrEntry[]) : []);
const ageOk = (ts: unknown, nowS: number, maxAge: number): boolean =>
  Number.isInteger(ts) && nowS - (ts as number) <= maxAge && (ts as number) - nowS <= CLOCK_TOLERANCE_S;

/**
 * Approve step-up (N29): challenge + verify the code from this request's body
 * with Supabase, then check the token it returns. Returns the new claims and
 * session, or a Response.
 */
async function stepUpWithCode(
  req: Request, target: SupabaseTarget, token: string, claims: Claims, user: Record<string, unknown>,
  jwks: jose.JWTVerifyGetKey, fetchImpl: FetchLike, now: Date,
): Promise<{ claims: Claims; session: { access_token: string; refresh_token: string; expires_in?: number } } | Response> {
  const body = await readJson(req.clone(), 8 * 1024);
  const code = body instanceof Response ? null : body.data.totp;
  if (typeof code !== 'string' || !TOTP_CODE.test(code)) return problem(403, 'step_up_required');
  const factor = verifiedTotp(user)[0];
  if (!factor) return problem(403, 'step_up_required');

  const fail = (status: number): Response => {
    if (status === 400 || status === 422) return problem(403, 'code_invalid');
    if (status === 401 || status === 403) return unauthorized();
    if (status === 429) return problem(429, 'rate_limited');
    return unavailable();
  };
  const fid = encodeURIComponent(factor.id);
  const ch = await authRequest(target, `/factors/${fid}/challenge`, { method: 'POST', token, body: {}, fetchImpl });
  const challengeId = ch.status === 200 ? (ch.data as { id?: unknown } | null)?.id : null;
  if (ch.status !== 200) return fail(ch.status);
  if (typeof challengeId !== 'string') return unavailable();
  const vr = await authRequest(target, `/factors/${fid}/verify`, { method: 'POST', token, body: { challenge_id: challengeId, code }, fetchImpl });
  if (vr.status !== 200) return fail(vr.status);
  const session = asSession(vr.data);
  if (!session) return unavailable();

  // Trust nothing Supabase hands back until it passes the same checks.
  const fresh = await verifyToken(session.access_token, target.base, jwks, now);
  if (fresh instanceof Response) return unavailable();
  if (fresh.sub !== claims.sub) return unavailable();
  if (claims.session_id && fresh.session_id !== claims.session_id) return unavailable();
  const nowS = Math.floor(now.getTime() / 1000);
  const totp = methodsOf(fresh).find((m) => m?.method === 'totp');
  if (fresh.aal !== 'aal2' || !totp || !ageOk(totp.timestamp, nowS, STEP_UP_MAX_AGE_S)) return problem(403, 'step_up_required');
  return { claims: fresh, session };
}

/**
 * Returns { user, setCookies } on success or a Response (401/403/429/503) to
 * send back as is. Throws only on a bad config (secret key present, bad URL).
 */
export async function guard(req: Request, context: Context | undefined | null, opts: GuardOptions & { deps?: GuardDeps } = {}): Promise<GuardResult | Response> {
  const { need = 'super_admin', stepUp = false, reset = false, source = 'cookie', live = false, deps = {} } = opts;
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const now = deps.now ?? new Date();
  const cfg = readAuthEnv(env);
  const target: SupabaseTarget = { base: upstreamBase('supabase', context, env), key: cfg.key };
  const jwks = deps.jwks ?? remoteJwks(target.base);

  let token = tokenFrom(req, source);
  if (!token) return unauthorized();

  let claims = await verifyToken(token, target.base, jwks, now);
  if (claims instanceof Response) return claims;
  const sub = claims.sub as string;

  // Role from profiles, read with the user's own token: RLS returns only their row.
  let rows: unknown;
  try {
    const res = await fetchImpl(`${target.base}/rest/v1/profiles?select=role&id=eq.${sub}`, {
      headers: { apikey: target.key, authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(SUPABASE_TIMEOUT_MS),
    });
    if (res.status === 401) return unauthorized();
    if (!res.ok) return unavailable();
    rows = await res.json();
  } catch {
    return unavailable();   // fail closed
  }
  const role = Array.isArray(rows) && rows.length === 1 ? (rows[0] as { role?: unknown } | null)?.role : null;
  if (role !== 'user' && role !== 'super_admin') return problem(403, 'no_access');
  if (need === 'super_admin' && role !== 'super_admin') return problem(403, 'no_access');

  const nowS = Math.floor(now.getTime() / 1000);
  let aal = claims.aal === 'aal2' ? 'aal2' : 'aal1';

  // Q24 (ASSUMPTION, recommended yes; ADR 0003 §8): every super_admin route
  // needs aal2. need: 'user' routes (/api/me, /api/auth/mfa/*) stay open at aal1.
  if (REQUIRE_AAL2_FOR_SUPER_ADMIN && need === 'super_admin' && aal !== 'aal2') return problem(403, 'step_up_required');

  let mfa: boolean | null = null;
  let email: string | null = null;
  const setCookies: string[] = [];
  if (stepUp || reset || live) {
    const u = await liveUser(target, token, sub, fetchImpl);
    if (u instanceof Response) return u;
    mfa = verifiedTotp(u).length > 0;
    email = typeof u.email === 'string' ? u.email : null;

    if (stepUp) {
      const up = await stepUpWithCode(req, target, token, claims, u, jwks, fetchImpl, now);
      if (up instanceof Response) return up;
      claims = up.claims;
      token = up.session.access_token;
      aal = 'aal2';
      const jar = new CookieJar(req);
      setSessionCookies(jar, up.session);
      setCookies.push(...jar.setCookies);
    }
  }

  if (reset) {
    // The newest sign-in (ignoring a TOTP step just after it) must be the recovery link, and recent.
    const amr = methodsOf(claims);
    const signIn = amr[0]?.method === 'totp' ? amr[1] : amr[0];
    const fresh = !!signIn && typeof signIn.method === 'string' && RESET_METHODS.has(signIn.method) && ageOk(signIn.timestamp, nowS, RESET_MAX_AGE_S);
    if (!fresh || (mfa && aal !== 'aal2')) return problem(403, 'reauth_required');
  }

  return {
    user: {
      id: sub,
      role,
      sessionId: typeof claims.session_id === 'string' ? claims.session_id : null,
      aal: aal as 'aal1' | 'aal2',
      mfa,
      email,
      accessToken: token,
    },
    setCookies,
  };
}

// ---------------------------------------------------------------------------
// Wrappers. Every function's default export is one of these; the route-coverage
// test reads the tag (routeTag) and fails on an untagged export.
// ---------------------------------------------------------------------------

export const ROUTE_TAG = Symbol.for('snack-deal-finder.route');

export type RouteTag =
  | { kind: 'guarded'; need: Need; stepUp: boolean; reset: boolean; source: 'cookie' | 'bearer'; origin: boolean }
  | { kind: 'public' };

export type NetlifyHandler = (req: Request, context: Context) => Promise<Response>;
export type GuardedHandler = (req: Request, context: Context, user: GuardUser) => Response | Promise<Response>;
export type PublicHandler = (req: Request, context: Context) => Response | Promise<Response>;

export function routeTag(fn: unknown): RouteTag | undefined {
  return typeof fn === 'function' ? (fn as unknown as Record<symbol, RouteTag | undefined>)[ROUTE_TAG] : undefined;
}

function tag(fn: NetlifyHandler, t: RouteTag): NetlifyHandler {
  Object.defineProperty(fn, ROUTE_TAG, { value: Object.freeze(t), enumerable: false });
  return fn;
}

/**
 * Guarded route: CSRF Origin check on POST/PUT/PATCH/DELETE (cookie routes),
 * then the guard, then the handler. Refuses to load if a Supabase secret is in
 * the environment; a missing URL or key fails each request (500, fail closed).
 * Handler errors become a bare 500 (no stack, no detail).
 */
export function guarded(opts: GuardOptions & { origin?: boolean }, handler: GuardedHandler): NetlifyHandler {
  assertNoSupabaseSecrets(process.env);
  const source = opts.source ?? 'cookie';
  const origin = opts.origin ?? source === 'cookie';
  const fn: NetlifyHandler = async (req, context) => {
    try {
      if (origin) {
        const bad = checkOrigin(req);
        if (bad) return bad;
      }
      const g = await guard(req, context, opts);
      if (g instanceof Response) return g;
      return withCookies(await handler(req, context, g.user), g.setCookies);
    } catch {
      return problem(500, 'server_error');
    }
  };
  return tag(fn, {
    kind: 'guarded', need: opts.need ?? 'super_admin', stepUp: !!opts.stepUp, reset: !!opts.reset, source, origin,
  });
}

/**
 * Public route (the /api/auth/* entry routes and nothing that touches business
 * data). Still refuses to load if a Supabase secret key is in the environment.
 * The handler does its own Origin check where it changes state.
 */
export function publicRoute(handler: PublicHandler): NetlifyHandler {
  assertNoSupabaseSecrets(process.env);
  const fn: NetlifyHandler = async (req, context) => {
    try {
      return await handler(req, context);
    } catch {
      return problem(500, 'server_error');
    }
  };
  return tag(fn, { kind: 'public' });
}
