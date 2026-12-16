// Every Netlify Function is behind the guard, or is one of the few public entry routes.
//
// A new function that forgets `guarded(...)` would be open to the world, so this test reads every
// file in netlify/functions and fails on it. Doc 07 ("A test lists every /api/* route and fails if
// one has no guard"). Owner: Quinn. Contract: docs/10 §1 (`guarded`, `publicRoute`, `_lib/auth.ts`).
//
// Two layers:
//   1. Static: the source of each function file (strong: it does not depend on how Nora tags).
//   2. Runtime: the module's default export carries the tag that guarded() / publicRoute() set.
//
// To allow one more public route, add its file to PUBLIC_FILES and say why in docs/ (ADR 0003 §4).
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// FUNCTIONS_DIR_OVERRIDE exists only so Quinn can prove this test against a scratch tree.
const FUNCTIONS_DIR = process.env.FUNCTIONS_DIR_OVERRIDE ?? join(ROOT, 'netlify', 'functions');

// ---- rules -------------------------------------------------------------------------------------

/** Functions that may use publicRoute(): the login-flow entry points under /api/auth/*, and the read-only public browse route (PUBLIC_BROWSE). */
const PUBLIC_FILES = /^(auth-[a-z0-9-]+|public-browse)\.mts$/;
/** Functions open to any signed-in user (not only super_admin): /api/me and the MFA routes (skill supabase-auth). */
const ANY_SIGNED_IN_FILES = /^(me|auth-[a-z0-9-]+)\.mts$/;
/** Functions that take `Authorization: Bearer` from our own sync function (ADR 0002). */
const BEARER_FILES = /^(deal-search-run|alert-send)\.mts$/;
/** The only function that asks for the Approve step-up. */
const STEP_UP_FILES = /^proposal-approve\.mts$/;

/** Files the Wave 1 plan says must exist. Missing one means a route has no function. */
const WAVE_1_FILES = [
  'me.mts',
  'agents.mts',
  'agent-chat.mts',
  'proposals.mts',
  'proposal-approve.mts',
  'usage.mts',
  'products.mts',
  'deals.mts',
  'prices.mts',
  'history.mts',
  'settings.mts',
  'favorites.mts',
  'alerts.mts',
  'trip.mts',
];
/** Wave 2 files. Required only when EXPECT_ALL_ROUTES=1 (Quinn's Wave 3 full run). */
const WAVE_2_FILES = ['deal-search.mts', 'deal-search-run.mts', 'deal-jobs.mts', 'lookup.mts', 'push.mts', 'alert-send.mts'];

/** Paths from docs/10 §1. `:name` parameters are compared by position, not by name. */
const CONTRACT_PATHS_WAVE_1 = [
  '/api/me',
  '/api/products',
  '/api/products/:id',
  '/api/deals',
  '/api/prices',
  '/api/prices/:id/confirm',
  '/api/history/:id',
  '/api/settings',
  '/api/favorites',
  '/api/favorites/:id',
  '/api/alerts',
  '/api/trip',
  '/api/agents',
  '/api/agents/:id/chat',
  '/api/proposals',
  '/api/proposals/:id',
  '/api/proposals/:id/approve',
  '/api/proposals/:id/reject',
  '/api/usage',
  // doc 07 names these auth routes explicitly
  '/api/auth/confirm',
  '/api/auth/reset',
  '/api/auth/refresh',
  '/api/auth/mfa/enroll',
  '/api/auth/mfa/verify',
];
const CONTRACT_PATHS_WAVE_2 = [
  '/api/deal-search',
  '/api/deal-jobs/:id',
  '/api/deal-jobs/:id/continue',
  '/api/deal-search-run',
  '/api/lookup/:id',
  '/api/push/subscribe',
  '/api/push/key',
  '/api/alert-send',
];

// ---- static analysis (pure, proved below) -------------------------------------------------------

type Analysis = { kind: 'guarded' | 'public' | null; paths: string[]; problems: string[] };

function stripComments(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
}

function normalizePath(p: string): string {
  return p.replace(/:[A-Za-z_][A-Za-z0-9_]*/g, ':id').replace(/\/+$/, '');
}

function analyze(file: string, source: string): Analysis {
  const src = stripComments(source);
  const problems: string[] = [];
  let kind: Analysis['kind'] = null;

  // default export must be guarded(...) or publicRoute(...), directly or through one const
  const direct = /export\s+default\s+(guarded|publicRoute)\s*(?:<[^>]*>)?\s*\(/.exec(src);
  if (direct) {
    kind = direct[1] === 'guarded' ? 'guarded' : 'public';
  } else {
    const named = /export\s+default\s+([A-Za-z_$][\w$]*)\s*;?/.exec(src);
    const viaConst = named
      ? new RegExp(`(?:const|let|var)\\s+${named[1]!.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*(guarded|publicRoute)\\s*(?:<[^>]*>)?\\s*\\(`).exec(src)
      : null;
    if (viaConst) kind = viaConst[1] === 'guarded' ? 'guarded' : 'public';
    else problems.push('default export is not wrapped in guarded(...) or publicRoute(...)');
  }

  // the wrappers must come from our _lib/auth, not be defined or faked locally
  const imported = /import\s*\{[^}]*\b(guarded|publicRoute)\b[^}]*\}\s*from\s*['"]\.\/_lib\/auth(?:\.[mc]?[jt]s)?['"]/.test(src);
  if (kind && !imported) problems.push("guarded/publicRoute are not imported from './_lib/auth'");
  if (/(?:function|const|let|var)\s+(guarded|publicRoute)\b/.test(src)) problems.push('guarded/publicRoute are declared locally');

  // v1-style handlers bypass the v2 wrapper
  if (/export\s+(?:const|async\s+function|function)\s+handler\b/.test(src)) problems.push('exports a v1 `handler`');

  // public routes: only the auth entry points
  if (kind === 'public' && !PUBLIC_FILES.test(file)) problems.push('publicRoute() outside the auth-* entry routes');

  // least privilege: business routes stay super_admin
  if (!ANY_SIGNED_IN_FILES.test(file) && /need\s*:\s*['"`](user|any|signed[-_ ]?in|public|none)['"`]/.test(src)) {
    problems.push('a business route is open to plain users (need: user/any)');
  }
  if (!BEARER_FILES.test(file) && /source\s*:\s*['"`]bearer['"`]/.test(src)) {
    problems.push("source: 'bearer' outside the background functions");
  }
  if (!STEP_UP_FILES.test(file) && /stepUp\s*:\s*(?!false\b)\S/.test(src)) {
    problems.push('stepUp used outside proposal-approve');
  }

  // route paths
  const paths: string[] = [];
  const cfg = /export\s+const\s+config\b[\s\S]*?(?:\n\}|\};)/.exec(src)?.[0] ?? '';
  const pathProp = /\bpath\s*:\s*(\[[^\]]*\]|['"`][^'"`]+['"`])/.exec(cfg);
  if (!pathProp) problems.push('no `config.path` (the function has no /api route)');
  else for (const m of pathProp[1]!.matchAll(/['"`]([^'"`]+)['"`]/g)) paths.push(m[1]!);
  for (const p of paths) {
    if (!p.startsWith('/api/')) problems.push(`path ${p} is not under /api/`);
    if (/\*/.test(p) && !/^\/api\/[a-z0-9-]+(\/[a-z0-9-]+)*\/\*$/.test(p)) problems.push(`path ${p} is a catch-all`);
  }
  if (kind === 'public' && !/\brateLimit\b/.test(cfg)) problems.push('public auth route without config.rateLimit');

  return { kind, paths, problems };
}

// ---- the analyzer proves itself ------------------------------------------------------------------

describe('analyze (the checker)', () => {
  const imp = `import { guarded } from './_lib/auth.ts';\nimport { publicRoute } from './_lib/auth.ts';\n`;
  const cfg = (p = '/api/x') => `export const config = { path: '${p}' };\n`;

  it('accepts a guarded default export', () => {
    expect(analyze('products.mts', imp + cfg() + `export default guarded({ need: 'super_admin' }, async (req) => new Response());`).problems).toEqual([]);
  });
  it('accepts a guarded handler assigned to a const first', () => {
    const r = analyze('products.mts', imp + cfg() + `const handler = guarded({}, async () => new Response());\nexport default handler;`);
    expect(r).toMatchObject({ kind: 'guarded', problems: [] });
  });
  it('accepts a public auth route with a rate limit', () => {
    const r = analyze('auth-login.mts', imp + `export const config = { path: '/api/auth/login', rateLimit: { windowLimit: 5 } };\nexport default publicRoute(async () => new Response());`);
    expect(r).toMatchObject({ kind: 'public', problems: [], paths: ['/api/auth/login'] });
  });

  const bad: Array<[string, string, string, RegExp]> = [
    ['an unguarded handler', 'products.mts', imp + cfg() + `export default async (req) => new Response('open');`, /not wrapped/],
    ['an unguarded handler via a const', 'products.mts', imp + cfg() + `const h = async () => new Response();\nexport default h;`, /not wrapped/],
    ['a v1 handler', 'products.mts', imp + cfg() + `export const handler = async () => ({ statusCode: 200 });\nexport default guarded({}, async () => new Response());`, /v1/],
    ['a locally faked guard', 'products.mts', cfg() + `const guarded = (o, h) => h;\nexport default guarded({}, async () => new Response());`, /(not imported|declared locally)/],
    ['a guard imported from somewhere else', 'products.mts', `import { guarded } from './fake.ts';\n` + cfg() + `export default guarded({}, async () => new Response());`, /not imported/],
    ['publicRoute on a business route', 'products.mts', imp + cfg() + `export default publicRoute(async () => new Response());`, /outside the auth/],
    ['a business route open to users', 'products.mts', imp + cfg() + `export default guarded({ need: 'user' }, async () => new Response());`, /open to plain users/],
    ['bearer on a normal route', 'products.mts', imp + cfg() + `export default guarded({ source: 'bearer' }, async () => new Response());`, /bearer/],
    ['step-up on a normal route', 'products.mts', imp + cfg() + `export default guarded({ stepUp: 'approve' }, async () => new Response());`, /stepUp/],
    ['no config path', 'products.mts', imp + `export default guarded({}, async () => new Response());`, /config\.path/],
    ['a path outside /api', 'products.mts', imp + cfg('/products') + `export default guarded({}, async () => new Response());`, /not under \/api/],
    ['a catch-all path', 'products.mts', imp + cfg('/*') + `export default guarded({}, async () => new Response());`, /(catch-all|not under)/],
    ['a public route without a rate limit', 'auth-login.mts', imp + cfg('/api/auth/login') + `export default publicRoute(async () => new Response());`, /rateLimit/],
  ];
  for (const [name, file, code, re] of bad) {
    it(`rejects ${name}`, () => expect(analyze(file, code).problems.join(' | ')).toMatch(re));
  }

  it('ignores code in comments', () => {
    const code = imp + cfg() + `// export default async () => new Response('open');\nexport default guarded({}, async () => new Response());`;
    expect(analyze('products.mts', code).problems).toEqual([]);
  });
  it('accepts the stepUp option only on proposal-approve, and "stepUp: false" anywhere', () => {
    expect(analyze('proposal-approve.mts', imp + cfg() + `export default guarded({ stepUp: 'approve' }, async () => new Response());`).problems).toEqual([]);
    expect(analyze('products.mts', imp + cfg() + `export default guarded({ stepUp: false }, async () => new Response());`).problems).toEqual([]);
  });
  it('normalizes path parameters', () => {
    expect(normalizePath('/api/products/:productId/')).toBe('/api/products/:id');
  });
});

// ---- the real functions --------------------------------------------------------------------------

function listFunctionEntries(): string[] {
  return existsSync(FUNCTIONS_DIR) ? readdirSync(FUNCTIONS_DIR).filter((n) => !n.startsWith('_')) : [];
}

const entries = listFunctionEntries();
const files = entries.filter((n) => n.endsWith('.mts'));
const analyses = new Map(files.map((f) => [f, analyze(f, readFileSync(join(FUNCTIONS_DIR, f), 'utf8'))]));

describe('netlify/functions layout', () => {
  it('holds only .mts function files, plus _lib and _generated', () => {
    // Netlify deploys every other top-level .js/.ts/.mjs file or folder as a function too.
    const stray = entries.filter((n) => !n.endsWith('.mts') || statSync(join(FUNCTIONS_DIR, n)).isDirectory());
    expect(stray, 'other files would be deployed as extra, unguarded functions; move helpers into _lib/').toEqual([]);
  });

  it('has every Wave 1 function file', () => {
    expect(WAVE_1_FILES.filter((f) => !files.includes(f))).toEqual([]);
  });

  it('has at least the auth entry routes', () => {
    expect(files.filter((f) => f.startsWith('auth-')).length).toBeGreaterThanOrEqual(5);
  });

  it.runIf(process.env.EXPECT_ALL_ROUTES === '1')('has every Wave 2 function file (EXPECT_ALL_ROUTES=1)', () => {
    expect(WAVE_2_FILES.filter((f) => !files.includes(f))).toEqual([]);
  });
});

describe('every function export is guarded or public (static)', () => {
  for (const f of files) {
    it(`${f}`, () => expect(analyses.get(f)!.problems).toEqual([]));
  }
});

describe('routes', () => {
  const claimed = new Map<string, string>();
  for (const [f, a] of analyses) for (const p of a.paths) claimed.set(`${f}:${normalizePath(p)}`, normalizePath(p));
  const all = [...claimed.values()];

  it('no two functions claim the same path', () => {
    const seen = new Map<string, string>();
    const clashes: string[] = [];
    for (const [f, a] of analyses) {
      for (const p of a.paths.map(normalizePath)) {
        if (seen.has(p) && seen.get(p) !== f) clashes.push(`${p}: ${seen.get(p)} and ${f}`);
        seen.set(p, f);
      }
    }
    expect(clashes).toEqual([]);
  });

  it('every Wave 1 path in the contract has a function', () => {
    const have = new Set(all);
    expect(CONTRACT_PATHS_WAVE_1.map(normalizePath).filter((p) => !have.has(p))).toEqual([]);
  });

  it('has the public auth routes (sign up, log in, forgot, Google, callback, log out ...)', () => {
    expect(all.filter((p) => p.startsWith('/api/auth/')).length).toBeGreaterThanOrEqual(9);
  });

  it.runIf(process.env.EXPECT_ALL_ROUTES === '1')('every Wave 2 path in the contract has a function (EXPECT_ALL_ROUTES=1)', () => {
    const have = new Set(all);
    expect(CONTRACT_PATHS_WAVE_2.map(normalizePath).filter((p) => !have.has(p))).toEqual([]);
  });
});

describe('every function export carries the guard tag (runtime)', () => {
  // The modules read their config when loaded, so give them placeholder values (no real key).
  beforeAll(() => {
    vi.stubEnv('SUPABASE_URL', 'https://example-project.supabase.co');
    vi.stubEnv('SUPABASE_PUBLISHABLE_KEY', 'sb_publishable_EXAMPLE');
    vi.stubEnv('APP_ORIGIN', 'http://localhost:9500');
  });

  /** Reads whatever tag guarded()/publicRoute() put on the exported function. */
  function readTag(fn: unknown): 'guarded' | 'public' | null {
    if (typeof fn !== 'function') return null;
    const keys: Array<string | symbol> = [...Object.getOwnPropertyNames(fn), ...Object.getOwnPropertySymbols(fn)];
    for (const key of keys) {
      const label = typeof key === 'symbol' ? (key.description ?? '') : key;
      if (!/route|guard|public/i.test(label)) continue;
      const value = (fn as unknown as Record<string | symbol, unknown>)[key];
      const obj = typeof value === 'object' && value ? (value as { kind?: unknown; type?: unknown; mode?: unknown; need?: unknown }) : null;
      // an object tag with a `need` (the role a guard asks for) is a guard; otherwise read its kind
      const text = typeof value === 'string' ? value : obj ? String(obj.kind ?? obj.type ?? obj.mode ?? (obj.need ? 'guarded' : '')) : value === true ? label : '';
      if (/public/i.test(text) || (value === true && /public/i.test(label))) return 'public';
      if (/guard|super|any|user/i.test(text) || (value === true && /guard/i.test(label))) return 'guarded';
    }
    return null;
  }

  for (const f of files) {
    it(`${f}`, async () => {
      const mod = (await import(/* @vite-ignore */ pathToFileURL(join(FUNCTIONS_DIR, f)).href)) as { default?: unknown };
      expect(typeof mod.default, 'default export must be the handler function').toBe('function');
      const tag = readTag(mod.default);
      expect(tag, 'the default export has no guard tag; wrap it in guarded() or publicRoute() from _lib/auth').not.toBeNull();
      expect(tag).toBe(analyses.get(f)!.kind);
    });
  }

  it('readTag understands the supported tag shapes', () => {
    const a = Object.assign(() => 0, { [Symbol.for('snack.route')]: { kind: 'guarded' } });
    const b = Object.assign(() => 0, { routeKind: 'public' });
    const c = Object.assign(() => 0, {});
    expect([readTag(a), readTag(b), readTag(c), readTag('x')]).toEqual(['guarded', 'public', null, null]);
  });
});
