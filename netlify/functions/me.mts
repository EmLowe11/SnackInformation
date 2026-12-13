// GET /api/me (ADR 0003 §4): the caller's own id, email, role, aal and
// whether an authenticator is set up. Decides which screens to show (the
// server still checks every route). Any user id in the query is ignored.
// Live session check, so a signed-out session gets 401 at once.
import type { Config } from '@netlify/functions';
import { guarded } from './_lib/auth.ts';
import { json } from './_lib/http.ts';

export default guarded({ need: 'user', live: true }, (_req, _context, user) =>
  json({ id: user.id, email: user.email, role: user.role, aal: user.aal, mfaEnrolled: user.mfa === true }));

export const config: Config = {
  path: '/api/me',
  method: ['GET'],
  rateLimit: { windowSize: 60, windowLimit: 60, aggregateBy: ['ip', 'domain'], action: 'rate_limit' },
};
