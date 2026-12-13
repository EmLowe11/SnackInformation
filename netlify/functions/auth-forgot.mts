// POST /api/auth/forgot { email } (ADR 0003 §4). Public. Always the same
// answer, padded to a fixed time (no account enumeration). The email link
// comes back to /api/auth/confirm (type=recovery).
import type { Config } from '@netlify/functions';
import { publicRoute } from './_lib/auth.ts';
import { CookieJar, checkOrigin, json, problem, readJson } from './_lib/http.ts';
import { answerNoSoonerThan, authTiming, createAuthClient, requestOrigin, supabaseTarget, validEmail } from './_lib/supabase.ts';

export default publicRoute(async (req, context) => {
  const bad = checkOrigin(req);
  if (bad) return bad;
  const body = await readJson(req, 4 * 1024);
  if (body instanceof Response) return body;
  const { email } = body.data;
  if (!validEmail(email)) return problem(400, 'invalid_field', { field: 'email' });

  const supabase = createAuthClient(supabaseTarget(context), new CookieJar(req));
  await answerNoSoonerThan(authTiming.floorMs, async () => {
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${requestOrigin(req)}/api/auth/confirm` });
  });
  return json({ ok: true, next: 'check_email' });
});

export const config: Config = {
  path: '/api/auth/forgot',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 3, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
