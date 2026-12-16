// Local run: mocks (Supabase, Anthropic, GitHub) on loopback + `netlify dev`.
//   node scripts/dev.mjs [--port-base N] [--no-seed] [--no-build]
// Default port base 8888 (app) with mocks at 54321, 54322, 54323.
// With --port-base N: app N, Supabase mock N+1, Anthropic N+2, GitHub N+3, static server N+4.
// Each port base gets its own run directory (own .netlify state and Blobs sandbox),
// so several developers can run side by side. No Netlify login is needed.
//
// Spike facts (netlify-cli 27.29.0, 2026-12-13):
//  - needs the hidden flag --internal-disable-edge-functions (edge functions need
//    Deno downloads) and --offline;
//  - the CLI's function worker rejects NODE_OPTIONS such as --use-openssl-ca, so
//    NODE_OPTIONS is removed for the child (no live HTTPS calls are made here);
//  - netlify dev needs the JS `typescript` package (5.x), not 7.x, to read function `config`.
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync, lstatSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from './build.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function parseArgs(argv) {
  const o = { base: null, seed: true, build: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--port-base') o.base = Number(argv[++i]);
    else if (a.startsWith('--port-base=')) o.base = Number(a.split('=')[1]);
    else if (a === '--no-seed') o.seed = false;
    else if (a === '--no-build') o.build = false;
    else throw new Error(`unknown argument ${a}`);
  }
  if (o.base !== null && (!Number.isInteger(o.base) || o.base < 1024 || o.base > 65000)) throw new Error('--port-base must be an integer from 1024 to 65000');
  return o;
}

export function portsFor(base) {
  if (base === null) return { app: 8888, supabase: 54321, anthropic: 54322, github: 54323, staticServer: 3999 };
  return { app: base, supabase: base + 1, anthropic: base + 2, github: base + 3, staticServer: base + 4 };
}

export function devEnv(ports, vapid) {
  const lo = (p) => `http://127.0.0.1:${p}`;
  return {
    // Placeholders only. Nothing here is a real key; the mocks accept anything.
    SUPABASE_URL: lo(ports.supabase),
    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_EXAMPLE',
    DEV_UPSTREAM_SUPABASE_URL: lo(ports.supabase),
    DEV_UPSTREAM_ANTHROPIC_URL: lo(ports.anthropic),
    DEV_UPSTREAM_GITHUB_URL: lo(ports.github),
    ANTHROPIC_API_KEY: 'dev-placeholder-anthropic',
    GITHUB_TOKEN: 'dev-placeholder-github',
    GITHUB_OWNER: 'example-owner',
    GITHUB_REPO: 'snack-deal-finder',
    GITHUB_BRANCH: 'main',
    INTERNAL_JOB_SECRET: randomBytes(24).toString('hex'),
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    DAILY_BUDGET_USD: '2',
    MONTHLY_BUDGET_USD: '25',
    OFF_CONTACT: 'dev@example.test',
    AGENTS_ENABLED: 'true',
    APP_ORIGIN: `http://localhost:${ports.app}`,
    // Public browsing is off unless you start dev with PUBLIC_BROWSE=true (only that exact value).
    PUBLIC_BROWSE: process.env.PUBLIC_BROWSE === 'true' ? 'true' : 'false',
  };
}

function link(target, path) {
  rmSync(path, { recursive: true, force: true });
  symlinkSync(target, path, 'dir');
}

function prepareRunDir(base, ports) {
  const dir = join(ROOT, 'node_modules', '.cache', 'sdf-dev', String(base ?? 'default'));
  mkdirSync(dir, { recursive: true });
  for (const name of ['node_modules']) link(join(ROOT, name), join(dir, name));
  rmSync(join(dir, 'package.json'), { force: true });
  cpSync(join(ROOT, 'package.json'), join(dir, 'package.json'));
  const toml = readFileSync(join(ROOT, 'netlify.toml'), 'utf8')
    .replace(/^\s*ignore\s*=.*$/m, '')
    .replace(/^\s*functions\s*=.*$/m, `  functions = ${JSON.stringify(join(ROOT, 'netlify', 'functions'))}`)
    + `\n[dev]\n  framework = "#static"\n  publish = "dist"\n  port = ${ports.app}\n  staticServerPort = ${ports.staticServer}\n  autoLaunch = false\n`;
  writeFileSync(join(dir, 'netlify.toml'), toml);
  return dir;
}

async function startMocks(ports) {
  const closers = [];
  for (const [file, port] of [['supabase-mock.mjs', ports.supabase], ['anthropic-mock.mjs', ports.anthropic], ['github-mock.mjs', ports.github]]) {
    const p = join(ROOT, 'tests', 'mocks', file);
    if (!existsSync(p)) { console.warn(`dev: ${file} not found yet, skipping that mock`); continue; }
    const mod = await import(pathToFileURL(p).href);
    const m = await mod.start({ port });
    console.log(`dev: ${file.replace('.mjs', '')} on ${m.url}`);
    closers.push(() => m.close());
  }
  return closers;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  const ports = portsFor(opts.base);
  const run = prepareRunDir(opts.base, ports);

  if (opts.build) build({ root: ROOT, outDir: join(run, 'dist') });

  const wp = await import('web-push');
  const webpush = wp.default ?? wp;
  const env = devEnv(ports, webpush.generateVAPIDKeys());
  const closers = await startMocks(ports);
  // Quinn's harness reads this file for the URLs (app, mocks, static server).
  const lo = (p) => `http://127.0.0.1:${p}`;
  const urlsFile = join(run, 'urls.json');
  writeFileSync(urlsFile, JSON.stringify({ app: `http://localhost:${ports.app}`, supabase: lo(ports.supabase), anthropic: lo(ports.anthropic), github: lo(ports.github), staticServer: lo(ports.staticServer), pid: process.pid }, null, 2));
  console.log(`dev: urls in ${urlsFile}`);

  const bin = process.env.NETLIFY_BIN || join(ROOT, 'node_modules', '.bin', 'netlify');
  const childEnv = { ...process.env, ...env, CI: 'true', NETLIFY_AUTH_TOKEN: '' };
  delete childEnv.NODE_OPTIONS;
  const child = spawn(bin, ['dev', '--offline', '--internal-disable-edge-functions', '--port', String(ports.app), '--functions', join(ROOT, 'netlify', 'functions')], {
    cwd: run, env: childEnv, stdio: 'inherit',
  });

  const stop = () => { child.kill('SIGTERM'); Promise.allSettled(closers.map((c) => c())).then(() => process.exit(0)); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  child.on('exit', (code) => { Promise.allSettled(closers.map((c) => c())).then(() => process.exit(code ?? 1)); });

  if (opts.seed) {
    const seed = join(ROOT, 'scripts', 'seed-dev.mjs');
    if (existsSync(seed)) {
      // Seed after the server answers. seed-dev.mjs refuses to run against production.
      const url = `http://localhost:${ports.app}/`;
      for (let i = 0; i < 60; i++) {
        try { const r = await fetch(url); if (r.status < 500) break; } catch { /* not up yet */ }
        await new Promise((r) => setTimeout(r, 1000));
      }
      spawn(process.execPath, [seed, ...(opts.base ? ['--port-base', String(opts.base)] : [])], { cwd: ROOT, env: { ...process.env, ...env }, stdio: 'inherit' });
    }
  }
  console.log(`dev: app at http://localhost:${ports.app}`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => { console.error(e.message); process.exit(1); });
}
