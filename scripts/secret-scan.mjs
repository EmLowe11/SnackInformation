// Secret scan (docs/07 patterns). Any match exits 1. Matched text is never
// printed in full: only the file, line and the first characters of the match.
//   dist/                     strict: not even the words may appear
//   source + function bundle  key-shaped values only (the guard's own code
//                             mentions the words sb_secret_ and service_role)
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const STRICT = /sk-ant-|github_pat_|ghp_|sb_secret_|service_role|eyJ[A-Za-z0-9_-]{20,}\./;
export const KEY_SHAPED = /sk-ant-[A-Za-z0-9_-]{10,}|github_pat_[A-Za-z0-9_]{10,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\./;

const SKIP_DIRS = new Set(['node_modules', '.git', 'test-results', 'playwright-report']);
const BINARY = /\.(png|jpe?g|gif|webp|ico|pdf|woff2?|ttf|zip|gz|br)$/i;

function* files(dir) {
  if (!existsSync(dir)) return;
  const st = statSync(dir);
  if (st.isFile()) { yield dir; return; }
  for (const name of readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    yield* files(join(dir, name));
  }
}

function scanTree(root, target, re, label, findings) {
  for (const file of files(join(root, target))) {
    if (BINARY.test(file)) continue;
    const text = readFileSync(file, 'utf8');
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const m = re.exec(lines[i]);
      if (m) findings.push({ area: label, file: relative(root, file).split(sep).join('/'), line: i + 1, hint: m[0].slice(0, 6) + '...' });
    }
  }
}

export function scan(root = resolve(dirname(fileURLToPath(import.meta.url)), '..')) {
  const findings = [];
  scanTree(root, 'dist', STRICT, 'dist', findings);
  for (const t of ['netlify', 'src', 'supabase', 'data', 'scripts', 'netlify.toml', '.env.example']) {
    scanTree(root, t, KEY_SHAPED, 'source', findings);
  }
  // Bundled functions (netlify build output), if present.
  for (const t of ['.netlify/functions', '.netlify/functions-internal', '.netlify/functions-serve']) {
    scanTree(root, t, KEY_SHAPED, 'function-bundle', findings);
  }
  // agents.json and env files must not be published.
  const dist = join(root, 'dist');
  for (const f of files(dist)) {
    const rel = relative(dist, f).split(sep).join('/');
    if (/(^|\/)(agents\.json|_generated\/|\.env)/.test(rel)) findings.push({ area: 'dist', file: 'dist/' + rel, line: 0, hint: 'forbidden file' });
  }
  return findings;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const findings = scan();
  if (findings.length) {
    for (const f of findings) console.error(`secret-scan: ${f.area} ${f.file}:${f.line} ${f.hint}`);
    console.error(`secret-scan: FAIL (${findings.length} finding(s))`);
    process.exit(1);
  }
  console.log('secret-scan: clean');
}
