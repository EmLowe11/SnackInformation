// Build: copy src/ and data/ into dist/, stamp sw.js, run build-agents.mjs.
// dist/ is the publish directory. Nothing under netlify/ is ever copied into it.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const FORBIDDEN_IN_DIST = [/(^|\/)_generated(\/|$)/, /(^|\/)agents\.json$/, /(^|\/)\.env/, /(^|\/)netlify(\/|$)/];

function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, base, out);
    else out.push(relative(base, p).split(sep).join('/'));
  }
  return out;
}

export function build({ root = resolve(dirname(fileURLToPath(import.meta.url)), '..'), outDir = null, runAgents = true, log = console.log } = {}) {
  const src = join(root, 'src');
  const data = join(root, 'data');
  const dist = outDir ? resolve(outDir) : join(root, 'dist');
  if (!existsSync(src)) throw new Error('build: src/ is missing');

  rmSync(dist, { recursive: true, force: true });
  mkdirSync(dist, { recursive: true });
  cpSync(src, dist, { recursive: true });
  if (existsSync(data)) cpSync(data, join(dist, 'data'), { recursive: true });

  // agents.json must never be published (it holds agent prompts and knowledge).
  if (runAgents) {
    const script = join(root, 'scripts', 'build-agents.mjs');
    if (existsSync(script)) {
      const r = spawnSync(process.execPath, [script], { cwd: root, stdio: 'inherit' });
      if (r.status !== 0) throw new Error('build: build-agents.mjs failed');
    } else {
      log('build: scripts/build-agents.mjs not found yet; skipping agents.json');
    }
  }

  const files = walk(dist);
  const bad = files.filter((f) => FORBIDDEN_IN_DIST.some((re) => re.test(f)));
  if (bad.length) throw new Error(`build: forbidden files in dist/: ${bad.join(', ')}`);

  // Version = hash of every published file except sw.js itself.
  const h = createHash('sha256');
  for (const f of files.filter((f) => f !== 'sw.js')) {
    h.update(f).update('\0').update(readFileSync(join(dist, f))).update('\0');
  }
  const version = h.digest('hex').slice(0, 12);

  const swPath = join(dist, 'sw.js');
  let stamped = false;
  if (existsSync(swPath)) {
    const precache = files
      .filter((f) => f !== 'sw.js' && !f.endsWith('.map'))
      .map((f) => '/' + posix.normalize(f));
    let text = readFileSync(swPath, 'utf8');
    if (!text.includes('__BUILD_VERSION__') || !text.includes('__PRECACHE__')) {
      throw new Error('build: sw.js is missing the __BUILD_VERSION__ or __PRECACHE__ placeholder');
    }
    text = text.split('__BUILD_VERSION__').join(version).split('__PRECACHE__').join(JSON.stringify(precache));
    writeFileSync(swPath, text);
    stamped = true;
  } else {
    log('build: src/sw.js not found yet; nothing to stamp');
  }
  log(`build: ${files.length} files in dist/, version ${version}${stamped ? ', sw.js stamped' : ''}`);
  return { version, files, stamped };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { build(); } catch (e) { console.error(e.message); process.exit(1); }
}
