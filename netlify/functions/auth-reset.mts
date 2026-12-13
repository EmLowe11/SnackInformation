// POST /api/auth/reset { password } — Set new password (ADR 0003 §4).
// Guard (reset mode): signed in, newest sign-in is a recovery link under
// 10 minutes old, aal2 if the account has an authenticator, live session
// check. After the change every session is signed out (global) and the
// cookies are cleared, so the recovery session can't be used twice and the
// person logs in again with the new password.
import type { Config } from '@netlify/functions';
import { guarded } from './_lib/auth.ts';
import { CookieJar, clearSessionCookies, json, problem, readJson } from './_lib/http.ts';
import { authRequest, supabaseTarget, validPassword } from './_lib/supabase.ts';

export default guarded({ need: 'user', reset: true }, async (req, context, user) => {
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  const { password } = body.data;
  if (!validPassword(password)) return problem(400, 'invalid_field', { field: 'password' });

  const target = supabaseTarget(context);
  const r = await authRequest(target, '/user', { method: 'PUT', token: user.accessToken, body: { password } });
  if (r.status === 422 || r.status === 400) return problem(400, 'invalid_field', { field: 'password' });
  if (r.status === 401 || r.status === 403) return problem(401, 'not_signed_in');
  if (r.status === 429) return problem(429, 'rate_limited');
  if (r.status !== 200) return problem(503, 'auth_unavailable');

  await authRequest(target, '/logout?scope=global', { method: 'POST', token: user.accessToken });
  const jar = new CookieJar(req);
  clearSessionCookies(jar);
  return json({ ok: true, next: 'log_in' }, { cookies: jar.setCookies });
});

export const config: Config = {
  path: '/api/auth/reset',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
