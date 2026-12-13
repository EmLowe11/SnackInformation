// Check every path in an Agent Console proposal before it is stored or committed.
// Deny list from CLAUDE.md; anything not on the allow-list is refused too.
const DENY = [/^\.claude\//, /^netlify\/functions\//, /^netlify\.toml$/, /^_headers$/, /^public\/_headers$/, /^package(-lock)?\.json$/, /^\.github\//, /^scripts\//, /(^|\/)\.env/];
const ALLOW = [/^src\//, /^public\//, /^docs\//, /^knowledge\//];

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
    'README.md': 'not on allow-list'
  };
  for (const [p, want] of Object.entries(cases)) assert.equal(checkPath(p), want, p);
  console.log('PASS path-allowlist', Object.keys(cases).length, 'cases');
}
