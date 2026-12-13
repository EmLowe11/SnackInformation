// POST /api/auth/mfa/verify { code, factorId? } (ADR 0003 §4). Challenge and
// verify a TOTP code in one step; new cookies at aal2. The factor is the
// account's verified TOTP factor, or (first enrollment only) the unverified
// one named by factorId. Wrong code -> one generic 400. Open at aal1.
import type { Config } from '@netlify/functions';
import { guarded } from './_lib/auth.ts';
import { CookieJar, json, problem, readJson, setSessionCookies } from './_lib/http.ts';
import { challengeAndVerify, supabaseTarget, TOTP_CODE } from './_lib/supabase.ts';

export default guarded({ need: 'user', live: true }, async (req, context, user) => {
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  const { code, factorId } = body.data;
  if (typeof code !== 'string' || !TOTP_CODE.test(code)) return problem(400, 'code_invalid');

  const totp = (user.factors ?? []).filter((f) => f.factor_type === 'totp');
  const verified = totp.find((f) => f.status === 'verified');
  const factor = verified ?? totp.find((f) => f.status === 'unverified' && f.id === factorId);
  if (!factor) return problem(400, 'code_invalid');

  const cv = await challengeAndVerify(supabaseTarget(context), user.accessToken, factor.id, code);
  if ('status' in cv) {
    if (cv.status === 400 || cv.status === 404 || cv.status === 422) return problem(400, 'code_invalid');
    if (cv.status === 401 || cv.status === 403) return problem(401, 'not_signed_in');
    if (cv.status === 429) return problem(429, 'rate_limited');
    return problem(503, 'auth_unavailable');
  }
  const jar = new CookieJar(req);
  setSessionCookies(jar, cv.session);
  return json({ ok: true, aal: 'aal2' }, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/mfa/verify',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
