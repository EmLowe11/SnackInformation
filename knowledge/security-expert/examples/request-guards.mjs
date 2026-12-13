// CSRF guard for state-changing Netlify Functions (OWASP CSRF cheat sheet):
// Sec-Fetch-Site first, Origin as the mandatory fallback.
const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function csrfCheck(req, siteOrigin) {
  if (!UNSAFE.has(req.method)) return { ok: true };
  const site = req.headers.get('sec-fetch-site');
  if (site) {
    if (site === 'same-origin') return { ok: true };
    if (['same-site', 'cross-site', 'none'].includes(site)) return { ok: false, why: `sec-fetch-site ${site}` };
    // unknown value: ignore the header and fall through (forward compatibility)
  }
  const origin = req.headers.get('origin');
  if (origin && origin === siteOrigin) return { ok: true };
  return { ok: false, why: origin ? 'origin mismatch' : 'no origin' };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const site = 'https://snack-deal-finder.netlify.app';
  const r = (method, h) => new Request(site + '/api/prices', { method, headers: h });
  assert.equal(csrfCheck(r('GET', { 'sec-fetch-site': 'cross-site' }), site).ok, true);
  assert.equal(csrfCheck(r('POST', { 'sec-fetch-site': 'same-origin' }), site).ok, true);
  assert.equal(csrfCheck(r('POST', { 'sec-fetch-site': 'cross-site', origin: site }), site).ok, false);
  assert.equal(csrfCheck(r('POST', { origin: site }), site).ok, true);               // old browser fallback
  assert.equal(csrfCheck(r('POST', { origin: 'https://evil.example' }), site).ok, false);
  assert.equal(csrfCheck(r('DELETE', {}), site).ok, false);
  assert.equal(csrfCheck(r('POST', { 'sec-fetch-site': 'future-value', origin: site }), site).ok, true);
  console.log('PASS request-guards');
}
