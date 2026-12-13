// POST /api/auth/signup { email, password } (ADR 0003 §4, §9). Public.
// Always "Check your email", padded to a fixed time, so nobody can tell which
// emails have accounts. Any `role` (or other field) in the body is ignored:
// no sign-up metadata is ever sent. Confirm email stays on in Supabase.
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { CookieJar, checkOrigin, json, problem, readJson } from './_lib/http.ts';
import { answerNoSoonerThan, authTiming, createAuthClient, requestOrigin, supabaseTarget, validEmail, validPassword } from './_lib/supabase.ts';

export default publicRoute(async (req, context) => {
  const bad = checkOrigin(req);
  if (bad) return bad;
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  const { email, password } = body.data;
  if (!validEmail(email)) return problem(400, 'invalid_field', { field: 'email' });
  if (!validPassword(password)) return problem(400, 'invalid_field', { field: 'password' });

  const target = supabaseTarget(context);
  const supabase = createAuthClient(target, new CookieJar(req));
  await answerNoSoonerThan(authTiming.floorMs, async () => {
    // Result deliberately unused: success, "already registered" and errors all look the same.
    await supabase.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: `${requestOrigin(req)}/api/auth/confirm` } });
  });
  return json({ ok: true, next: 'check_email' });
});

export const config: Config = {
  path: '/api/auth/signup',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
