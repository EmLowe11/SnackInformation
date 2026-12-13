// POST /api/auth/mfa/enroll (ADR 0003 §3, §4). Start TOTP enrollment: returns
// the QR code and secret once. 409 if the account already has a verified
// factor (live check), so a script can't add its own authenticator. There is
// no unenroll route: factors are removed only in the Supabase dashboard.
// Open at aal1 to any signed-in user.
import type { Config } from '@netlify/functions';
import { guarded } from './_lib/auth.ts';
import { json, problem } from './_lib/http.ts';
import { authRequest, supabaseTarget } from './_lib/supabase.ts';

export default guarded({ need: 'user', live: true }, async (_req, context, user) => {
  if (user.mfa) return problem(409, 'conflict');
  const r = await authRequest(supabaseTarget(context), '/factors', {
    method: 'POST', token: user.accessToken,
    body: { factor_type: 'totp', friendly_name: 'Authenticator app', issuer: 'Snack Deal Finder' },
  });
  if (r.status === 422) return problem(409, 'conflict');
  if (r.status === 401 || r.status === 403) return problem(401, 'not_signed_in');
  if (r.status === 429) return problem(429, 'rate_limited');
  const d = r.data as { id?: unknown; totp?: { qr_code?: unknown; secret?: unknown; uri?: unknown } } | null;
  if (r.status !== 200 || typeof d?.id !== 'string' || typeof d.totp?.secret !== 'string') return problem(503, 'auth_unavailable');
  const qr = typeof d.totp.qr_code === 'string' && d.totp.qr_code.startsWith('data:image/svg+xml') ? d.totp.qr_code : null;
  return json({ factorId: d.id, qrCode: qr, secret: d.totp.secret, uri: typeof d.totp.uri === 'string' ? d.totp.uri : null });
});

export const config: Config = {
  path: '/api/auth/mfa/enroll',
  method: ['POST'],
  rateLimit: { windowSize: 60, windowLimit: 5, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
