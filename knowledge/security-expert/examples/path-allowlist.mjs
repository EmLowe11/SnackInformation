// Check every path (and file content) in an Agent Console proposal before it is
// stored or committed. Run again at commit time against the same base_sha.
// Deny list from CLAUDE.md and docs/06 §4 (A17, 2026-12-13), hardened after Vera's
// path attacks (nested CLAUDE.md, case and Unicode tricks). Anything not on the
// allow-list is refused too. Deny wins.
//
// Order matters: (1) ASCII-only charset, before anything else, so no later check
// ever sees a lookalike, bidi, zero-width or control character; (2) no segment
// that starts or ends with "."; (3) DENY on the LOWERCASED path; (4) ALLOW on the
// path as written (case-sensitive: "Docs/x.md" is not "docs/x.md"); (5) case
// collision with a path that already exists at base_sha.

// Allowed characters. No spaces, no backslash, no NUL, no non-ASCII; no empty
// segment, no leading or trailing "/". Anything else is refused outright.
const SAFE_PATH = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;

// Matched against the lowercased path, so write patterns in lowercase.
const DENY = [
  /(^|\/)\.claude\//,                                                     // agent prompts, at any depth (Claude Code loads nested ones)
  /(^|\/)claude(\.local)?\.md$/, /(^|\/)\.mcp\.json$/,                    // nested CLAUDE.md, CLAUDE.local.md, MCP config
  /^knowledge\//,                                                         // the notes agents prefer over memory
  /^netlify\/(functions|edge-functions)\//, /(^|\/)\.netlify\//,          // server code; .netlify at any depth
  /^supabase\//,                                                          // RLS and migrations
  /(^|\/)netlify\.toml$/, /(^|\/)_headers$/, /(^|\/)_redirects$/,         // config at any depth (publish dir may be public/ or dist/)
  /(^|\/)sw\.js$/, /(^|\/)sw\.(m?js|cjs|ts)(\.map)?$/,                     // the service worker sees every request
  /(^|\/)[a-z0-9._-]*worker[a-z0-9._-]*\.(m?js|cjs|ts)(\.map)?$/,         // any other script that could be one (worker.js, service-worker.js); the app has no web workers
  /(^|\/)package(-lock)?\.json$/, /(^|\/)(yarn\.lock|pnpm-lock\.yaml)$/,   // supply chain
  /^\.github\//, /^scripts\//, /(^|\/)\.env/, /secret/, /\.(pem|key)$/,
  /(^|\/)agents\.json$/,                                                  // agent prompts, if ever copied under data/ or src/
  // Security and architecture records, and the Console's own UI
  /^docs\/05-architecture\.md$/, /^docs\/06-agent-console-and-security\.md$/,
  /^docs\/adr\//, /^docs\/expert-roster\.md$/, /^docs\/agent-brains\.md$/,
  /^docs\/08-owner-decisions\.md$/,                                       // only the owner's own answers, in reviewed sessions
  // The Console front end and its HTML entry, under src/ and under public/ (doc 06 section 4)
  /^(src|public)\/console\//, /^(src|public)\/agents\.html$/,
];
const ALLOW = [/^src\//, /^public\//, /^docs\//, /^data\/[^/]+\.json$/];

export function isDenied(path) {
  const p = path.toLowerCase();
  return DENY.some((re) => re.test(p));
}

// raw: the proposed path. existing: optional Set or array of every path in the
// repo at base_sha (from the git tree). A new path that differs only by case from
// an existing file or folder is refused: it would overwrite it on macOS and Windows.
export function checkPath(raw, existing = null) {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) return 'bad path';
  if (!SAFE_PATH.test(raw)) {
    if (raw.startsWith('/')) return 'absolute path';
    if (/(^|\/)\/|\/$/.test(raw) || raw.includes('//')) return 'dot or empty segment';
    return 'bad characters';
  }
  const parts = raw.split('/');
  if (parts.some((p) => p.startsWith('.') || p.endsWith('.'))) return 'dot segment';
  if (isDenied(raw)) return 'denied path';
  if (!ALLOW.some((re) => re.test(raw))) return 'not on allow-list';
  if (existing) {
    const known = new Set();
    for (const e of existing) {
      const ps = e.split('/');
      for (let i = 1; i <= ps.length; i++) known.add(ps.slice(0, i).join('/'));
    }
    const byLower = new Map();
    for (const k of known) byLower.set(k.toLowerCase(), [...(byLower.get(k.toLowerCase()) ?? []), k]);
    // Check the file and every folder above it.
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join('/');
      const same = byLower.get(prefix.toLowerCase());
      if (same && !same.includes(prefix)) return 'case collision with existing path';
    }
  }
  return null;
}

// Content checks. A tripwire, not a proof: the real control is the owner reading the
// whole diff before Approve. A service worker or a secret must never arrive through
// the Console; sw.js changes only in a reviewed Claude Code session.
const SW_WORDS = /serviceworker|importscripts|service-worker-allowed/i;
const SECRET_WORDS = /sk-ant-|ghp_|github_pat_|-----BEGIN|sb_secret_|service_role|eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{10,}/;

export function checkContent(path, text) {
  if (typeof text !== 'string') return 'bad content';
  if (SW_WORDS.test(text)) return 'service worker code';
  if (SECRET_WORDS.test(text)) return 'secret-looking content';
  if (!/\.md$/i.test(path)) {
    // Undo common hiding tricks in scripts: serviceWorker, 'service'+'Worker', "service" "Worker".
    const flat = text
      .replace(/\\u\{([0-9a-f]+)\}|\\u([0-9a-f]{4})|\\x([0-9a-f]{2})/gi,
        (_, a, b, c) => String.fromCodePoint(parseInt(a ?? b ?? c, 16)))
      .replace(/['"`+\s\\]/g, '');
    if (SW_WORDS.test(flat)) return 'service worker code (hidden)';
  }
  return null;
}

// Whole proposal: files = [{ path, content }]. Returns null or the first problem.
export function checkProposal(files, existing = null) {
  if (!Array.isArray(files) || files.length === 0 || files.length > 10) return 'file count';
  const seen = new Set();
  for (const f of files) {
    const bad = checkPath(f?.path, existing);
    if (bad) return `${f?.path}: ${bad}`;
    const key = f.path.toLowerCase();
    if (seen.has(key)) return `${f.path}: duplicate path`;
    seen.add(key);
    const badContent = checkContent(f.path, f.content);
    if (badContent) return `${f.path}: ${badContent}`;
  }
  return null;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  // All non-ASCII characters below are written as \u escapes so this file is unambiguous.

  const cases = {
    // allowed
    'src/copy/empty-state.json': null,
    'docs/notes.md': null,
    'data/stores.json': null,
    // existing deny list
    '.claude/agents/deal-finder.md': 'dot segment',
    'netlify/functions/commit.mts': 'denied path',
    'netlify.toml': 'denied path',
    'public/_headers': 'denied path',
    'public/_redirects': 'denied path',
    'public/netlify.toml': 'denied path',
    'dist/_headers': 'denied path',
    'public/sw.js': 'denied path',
    'netlify/edge-functions/auth.ts': 'denied path',
    'package.json': 'denied path',
    'knowledge/deal-finder/docs/retailer-terms-and-suppliers.md': 'denied path',
    'CLAUDE.md': 'denied path',
    'supabase/migrations/0001_profiles.sql': 'denied path',
    'src/config/supabase-secret.json': 'denied path',
    'docs/08-owner-decisions.md': 'denied path',
    'public/.env': 'dot segment',
    '.github/workflows/x.yml': 'dot segment',
    'scripts/build-agents.mjs': 'denied path',
    'README.md': 'not on allow-list',
    'data/nested/x.json': 'not on allow-list',
    // basic shape
    'src/../netlify.toml': 'dot segment',
    '/etc/passwd': 'absolute path',
    'src//x.js': 'dot or empty segment',
    'src/x.js/': 'dot or empty segment',
    'src\\x.js': 'bad characters',
    'src/a\0b.js': 'bad characters',
    // B2 / S9: Claude Code prompt surfaces below the root
    'docs/CLAUDE.md': 'denied path',
    'src/CLAUDE.md': 'denied path',
    'public/CLAUDE.local.md': 'denied path',
    'docs/CLAUDE.local.md': 'denied path',
    'src/.claude/agents/x.md': 'dot segment',
    'docs/.claude/skills/x/SKILL.md': 'dot segment',
    'src/.claude/settings.json': 'dot segment',
    'public/.mcp.json': 'dot segment',
    // case variants (collide on macOS / Windows checkouts)
    'docs/08-Owner-Decisions.md': 'denied path',
    'docs/08-owner-decisions.MD': 'denied path',
    'public/SW.js': 'denied path',
    'public/_Headers': 'denied path',
    'public/Netlify.toml': 'denied path',
    'src/Package.json': 'denied path',
    'Docs/notes.md': 'not on allow-list',
    // lookalikes and invisible characters
    ['docs/08‐owner-decisions.md']: 'bad characters', // U+2010 hyphen
    ['public/sѡ.js']: 'bad characters',               // Cyrillic omega-like w
    ['public/ѕw.js']: 'bad characters',               // Cyrillic dze for s
    ['docs/a‮gnp.md']: 'bad characters',              // bidi override
    ['docs/zero​width.md']: 'bad characters',         // zero-width space
    ['docs/café.md']: 'bad characters',               // any non-ASCII
    // trailing space / dot, dot-dirs
    'docs/notes.md ': 'bad characters',
    'docs/notes.md.': 'dot segment',
    'public/.well-known/assetlinks.json': 'dot segment',
    'public/.netlify/v1/config.json': 'dot segment',
    'src/.env.production': 'dot segment',
    // other service-worker names
    'public/service-worker.js': 'denied path',
    'public/worker.js': 'denied path',
    'src/my-Worker.MJS': 'denied path',
    'src/sw.mjs': 'denied path',
    'public/sw.js.map': 'denied path',
    // security and architecture records, Console UI
    'docs/05-architecture.md': 'denied path',
    'docs/06-agent-console-and-security.md': 'denied path',
    'docs/adr/0003-supabase-auth.md': 'denied path',
    'docs/expert-roster.md': 'denied path',
    'docs/agent-brains.md': 'denied path',
    'src/console/app.js': 'denied path',
    'src/Console/app.js': 'denied path',
    'src/console/app.css': 'denied path',
    'public/console/app.js': 'denied path',
    'public/Console/diff.js': 'denied path',
    'src/agents.html': 'denied path',
    'src/Agents.HTML': 'denied path',
    'public/agents.html': 'denied path',
    // near misses stay allowed (only the exact Console paths are denied)
    'src/index.html': null,
    'public/icons/logo.svg': null,
    'src/consoles/x.js': null,
    'src/js/console.js': null,
    'public/agents-list.html': null,
    'data/agents.json': 'denied path',
  };

  for (const [p, want] of Object.entries(cases)) assert.equal(checkPath(p), want, JSON.stringify(p));

  // Defense in depth: the deny list alone (without the dot rule) also catches every dot-dir attack.
  for (const p of ['.claude/agents/x.md', 'src/.claude/agents/x.md', 'docs/.claude/skills/x/SKILL.md', 'src/.claude/settings.json',
    'public/.mcp.json', 'public/.netlify/v1/config.json', 'src/.env.production', '.github/workflows/x.yml', 'a/.CLAUDE/x'])
    assert.equal(isDenied(p), true, `isDenied ${p}`);

  // Case collision with a path that exists at base_sha
  const existing = new Set(['src/App.js', 'src/ui/Menu.js', 'docs/Notes.md', 'public/icons/192.png']);
  assert.equal(checkPath('src/App.js', existing), null, 'exact path: an edit');
  assert.equal(checkPath('src/app.js', existing), 'case collision with existing path');
  assert.equal(checkPath('src/APP.JS', existing), 'case collision with existing path');
  assert.equal(checkPath('src/ui/menu.js', existing), 'case collision with existing path');
  assert.equal(checkPath('src/UI/new.js', existing), 'case collision with existing path', 'folder differs by case');
  assert.equal(checkPath('docs/notes.md', existing), 'case collision with existing path');
  assert.equal(checkPath('src/ui/Other.js', existing), null);
  assert.equal(checkPath('src/new.js', existing), null);
  assert.equal(checkPath('src/app.js', ['src/App.js']), 'case collision with existing path', 'array works too');
  assert.equal(checkPath('src/app.js'), null, 'without a tree there is nothing to compare');

  // Content checks
  const contentCases = [
    ['src/a.js', 'navigator.serviceWorker.register("/sw.js")', 'service worker code'],
    ['src/a.js', 'navigator.SERVICEWORKER.register("/x")', 'service worker code'],
    ['public/w.js', 'importScripts("x.js")', 'service worker code'],
    ['data/h.json', '{"h":"Service-Worker-Allowed: /"}', 'service worker code'],
    ['docs/notes.md', 'we register a serviceWorker', 'service worker code'],
    ['src/a.js', "navigator['service'+'Worker'].register('/x')", 'service worker code (hidden)'],
    ['src/a.js', "navigator['\\u0073erviceWorker']", 'service worker code (hidden)'],
    ['src/a.js', "navigator['\\x73erviceWorker']", 'service worker code (hidden)'],
    ['src/a.js', 'navigator["service" + \n "Worker"]', 'service worker code (hidden)'],
    ['src/a.js', 'const k = "sk-ant-api03-abc"', 'secret-looking content'],
    // N30: the fake token is built at runtime, so no source scan ever sees a real-looking literal.
    ['src/a.js', `const t = "${['ghp', 'abcdefghijklmnopqrstuvwxyz0123456789'].join('_')}"`, 'secret-looking content'],
    ['src/a.js', 'github_pat_11ABC', 'secret-looking content'],
    ['docs/k.md', '-----BEGIN PRIVATE KEY-----', 'secret-looking content'],
    ['src/a.js', 'const s = "sb_secret_abc123"', 'secret-looking content'],
    ['src/a.js', 'const k = "service_role"', 'secret-looking content'],
    ['src/a.js', 'const j = "' + ['eyJhbGciOiJFUzI1NiIsInR5cCI6IkpXVCJ9', 'eyJzdWIiOiIxMjM0NTY3ODkwIn0', 'sig'].join('.') + '"', 'secret-looking content'],
    ['docs/04.md', 'A service worker caches the app shell.', null],   // prose in docs is fine
    ['src/a.js', 'const msg = "Service unavailable. Worker busy."', null],
    ['src/copy.json', '{"title":"Know your cost before you buy"}', null],
  ];
  for (const [p, text, want] of contentCases) assert.equal(checkContent(p, text), want, `${p}: ${text.slice(0, 40)}`);

  // Whole proposals
  assert.equal(checkProposal([{ path: 'docs/notes.md', content: 'hi' }]), null);
  assert.match(checkProposal([{ path: 'docs/CLAUDE.md', content: 'x' }]), /denied path/);
  assert.match(checkProposal([{ path: 'docs/a.md', content: 'x' }, { path: 'docs/A.md', content: 'y' }]), /duplicate path/);
  assert.match(checkProposal([{ path: 'src/a.js', content: 'importScripts()' }]), /service worker/);
  assert.equal(checkProposal([]), 'file count');
  assert.equal(checkProposal(Array.from({ length: 11 }, (_, i) => ({ path: `docs/n${i}.md`, content: 'x' }))), 'file count');
  assert.equal(checkProposal([{ path: 'docs/a.md' }]), 'docs/a.md: bad content');

  console.log('PASS path-allowlist', Object.keys(cases).length, 'path cases,', contentCases.length, 'content cases');
}
