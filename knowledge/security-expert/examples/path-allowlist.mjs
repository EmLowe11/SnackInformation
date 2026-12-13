// Check every path in an Agent Console proposal before it is stored or committed.
// Deny list from CLAUDE.md and docs/06 §4 (A17, 2026-12-13); anything not on the
// allow-list is refused too. Deny wins.
const DENY = [
  /^\.claude\//, /^knowledge\//, /^CLAUDE\.md$/,                        // agent prompts and the notes agents prefer over memory
  /^netlify\/(functions|edge-functions)\//, /^\.netlify\//, /^supabase\//, // server code, RLS and migrations
  /(^|\/)netlify\.toml$/, /(^|\/)_headers$/, /(^|\/)_redirects$/,          // config at any depth (publish dir may be public/ or dist/)
  /(^|\/)sw\.js$/,                                                        // the service worker sees every request
  /(^|\/)package(-lock)?\.json$/, /(^|\/)(yarn\.lock|pnpm-lock\.yaml)$/,   // supply chain
  /^\.github\//, /^scripts\//, /(^|\/)\.env/, /secret/i, /\.(pem|key)$/,
  /^docs\/08-owner-decisions\.md$/,                                       // only the owner's own answers, in reviewed sessions
];
const ALLOW = [/^src\//, /^public\//, /^docs\//, /^data\/[^/]+\.json$/];

export function checkPath(raw) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) return 'bad path';
  if (raw.includes('\\') || raw.includes('\0') || /[\u0000-\u001f]/.test(raw)) return 'bad characters';
  if (raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) return 'absolute path';
  const parts = raw.split('/');
  if (parts.some((p) => p === '' || p === '.' || p === '..')) return 'dot or empty segment';
  if (raw !== raw.normalize('NFC')) return 'not NFC';
  if (DENY.some((re) => re.test(raw))) return 'denied path';
  if (!ALLOW.some((re) => re.test(raw))) return 'not on allow-list';
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const cases = {
    'src/copy/empty-state.json': null,
    'docs/notes.md': null,
    '.claude/agents/deal-finder.md': 'denied path',
    'netlify/functions/commit.mts': 'denied path',
    'netlify.toml': 'denied path',
    'public/_headers': 'denied path',
    'src/../netlify.toml': 'dot or empty segment',
    '/etc/passwd': 'absolute path',
    'src//x.js': 'dot or empty segment',
    'src\\x.js': 'bad characters',
    'public/.env': 'denied path',
    'package.json': 'denied path',
    'README.md': 'not on allow-list',
    'data/stores.json': null,
    'data/nested/x.json': 'not on allow-list',
    'knowledge/deal-finder/docs/retailer-terms-and-suppliers.md': 'denied path',
    'CLAUDE.md': 'denied path',
    'supabase/migrations/0001_profiles.sql': 'denied path',
    'dist/_headers': 'denied path',
    'public/_redirects': 'denied path',
    'public/netlify.toml': 'denied path',
    'public/sw.js': 'denied path',
    'netlify/edge-functions/auth.ts': 'denied path',
    'src/config/supabase-secret.json': 'denied path',
    'docs/08-owner-decisions.md': 'denied path',
    'docs/adr/0003-supabase-auth.md': null
  };
  for (const [p, want] of Object.entries(cases)) assert.equal(checkPath(p), want, p);
  console.log('PASS path-allowlist', Object.keys(cases).length, 'cases');
}
