// Local mock of the GitHub Git Data API for tests and `npm run dev` (docs/10 §1). Owner: Otto.
// Reachable only through the dev-only loopback override DEV_UPSTREAM_GITHUB_URL.
//
// Seeds from `files` ({ path: text }) or, when none are given, from the local
// checkout's HEAD (`git ls-tree -r HEAD`; blob text read lazily with `git cat-file`).
// Blob SHAs are real git blob SHAs; tree and commit SHAs are 40-hex fakes.
//
// Routes under /repos/:owner/:repo (any owner/repo):
//   GET   /git/ref/heads/:branch          GET /git/commits/:sha     GET /git/trees/:sha[?recursive=1]
//   GET   /git/blobs/:sha                 POST /git/trees           POST /git/commits
//   PATCH /git/refs/heads/:branch {sha, force}  (force:false must be a fast-forward, else 422)
// Every route needs `Authorization: Bearer ...` (else 401).
// Test controls (in-process via the returned object, or over HTTP):
//   push(files, message)       someone else pushes: { path: text | null } (null deletes)
//   failNext(op, status)       the next call to op ("get-ref", "create-tree", "create-commit", "update-ref", ...) fails
//   GET /__mock/calls, POST /__mock/push {files, message}, POST /__mock/fail {op, status}, GET /__mock/head
//
// export async function start({ port, files, branch }) → { url, close, calls, push, failNext, head, readFile }
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const sha1 = (s) => createHash('sha1').update(s).digest('hex');
const blobSha = (text) => { const b = Buffer.from(text, 'utf8'); return sha1(Buffer.concat([Buffer.from(`blob ${b.length}\0`), b])); };

export async function start({ port = 54323, host = '127.0.0.1', files = null, branch = 'main' } = {}) {
  const blobs = new Map();   // sha -> text | () => text
  const trees = new Map();   // sha -> Map(path -> {mode, type, sha})
  const commits = new Map(); // sha -> {tree, parents, message}
  const refs = new Map();
  const calls = [];
  const failures = new Map();
  let n = 0;

  const putTree = (entries) => { const s = sha1(`tree ${n++} ${JSON.stringify([...entries])}`); trees.set(s, entries); return s; };
  const putCommit = (tree, parents, message) => { const s = sha1(`commit ${n++} ${tree} ${parents.join(',')} ${message}`); commits.set(s, { tree, parents, message }); return s; };

  // Seed
  const seed = new Map();
  if (files) {
    for (const [p, text] of Object.entries(files)) { const s = blobSha(text); blobs.set(s, text); seed.set(p, { mode: '100644', type: 'blob', sha: s }); }
  } else {
    const out = execFileSync('git', ['ls-tree', '-r', '--full-tree', 'HEAD'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    for (const line of out.split('\n')) {
      const m = line.match(/^(\d{6}) (blob|commit) ([0-9a-f]{40})\t(.+)$/);
      if (!m) continue;
      const [, mode, type, s, p] = m;
      seed.set(p, { mode, type, sha: s });
      if (type === 'blob') blobs.set(s, () => execFileSync('git', ['cat-file', 'blob', s], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
    }
  }
  refs.set(branch, putCommit(putTree(seed), [], 'seed'));

  const blobText = (s) => { const v = blobs.get(s); if (v === undefined) return undefined; const t = typeof v === 'function' ? v() : v; blobs.set(s, t); return t; };

  function listing(entries) {
    // A recursive listing has the folders too.
    const out = new Map();
    for (const [p, e] of entries) {
      const parts = p.split('/');
      for (let i = 1; i < parts.length; i++) { const d = parts.slice(0, i).join('/'); if (!out.has(d)) out.set(d, { path: d, mode: '040000', type: 'tree', sha: sha1(`dir ${d}`) }); }
      out.set(p, { path: p, ...e });
    }
    return [...out.values()].sort((a, b) => a.path.localeCompare(b.path));
  }

  function push(changes, message = 'someone else pushed') {
    const head = refs.get(branch);
    const entries = new Map(trees.get(commits.get(head).tree));
    for (const [p, text] of Object.entries(changes)) {
      if (text === null) entries.delete(p);
      else { const s = blobSha(text); blobs.set(s, text); entries.set(p, { mode: '100644', type: 'blob', sha: s }); }
    }
    const c = putCommit(putTree(entries), [head], message);
    refs.set(branch, c);
    return c;
  }
  function isAncestor(anc, c) {
    const seen = new Set();
    const stack = [c];
    while (stack.length) { const x = stack.pop(); if (x === anc) return true; if (seen.has(x)) continue; seen.add(x); stack.push(...(commits.get(x)?.parents ?? [])); }
    return false;
  }
  const readFileAt = (path, ref = branch) => {
    const c = commits.get(refs.get(ref) ?? ref);
    const e = c && trees.get(c.tree).get(path);
    return e ? blobText(e.sha) : undefined;
  };

  const server = createServer(async (req, res) => {
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    try {
      const url = new URL(req.url, 'http://x');
      let raw = '';
      for await (const c of req) raw += c;
      const body = raw ? JSON.parse(raw) : null;
      if (url.pathname === '/__mock/calls') return send(200, calls);
      if (url.pathname === '/__mock/head') return send(200, { sha: refs.get(branch), message: commits.get(refs.get(branch)).message });
      if (url.pathname === '/__mock/push' && req.method === 'POST') return send(200, { sha: push(body.files ?? {}, body.message) });
      if (url.pathname === '/__mock/fail' && req.method === 'POST') { failures.set(body.op, body.status); return send(200, { ok: true }); }

      const m = url.pathname.match(/^\/repos\/[^/]+\/[^/]+(\/.*)$/);
      if (!m) return send(404, { message: 'Not Found' });
      const path = m[1];
      const op =
        req.method === 'GET' && path.startsWith('/git/ref/heads/') ? 'get-ref'
        : req.method === 'GET' && path.startsWith('/git/commits/') ? 'get-commit'
        : req.method === 'GET' && path.startsWith('/git/trees/') ? 'get-tree'
        : req.method === 'GET' && path.startsWith('/git/blobs/') ? 'get-blob'
        : req.method === 'POST' && path === '/git/trees' ? 'create-tree'
        : req.method === 'POST' && path === '/git/commits' ? 'create-commit'
        : req.method === 'PATCH' && path.startsWith('/git/refs/heads/') ? 'update-ref'
        : 'unknown';
      calls.push({ op, method: req.method, path, body, auth: Boolean(req.headers.authorization), apiVersion: req.headers['x-github-api-version'] ?? null });
      if (!/^Bearer \S+$/.test(req.headers.authorization ?? '')) return send(401, { message: 'Bad credentials' });
      if (failures.has(op)) { const s = failures.get(op); failures.delete(op); return send(s, { message: 'mock failure' }); }

      switch (op) {
        case 'get-ref': {
          const sha = refs.get(decodeURIComponent(path.slice('/git/ref/heads/'.length)));
          return sha ? send(200, { ref: `refs/heads/${branch}`, object: { type: 'commit', sha } }) : send(404, { message: 'Not Found' });
        }
        case 'get-commit': {
          const s = path.split('/').pop(); const c = commits.get(s);
          return c ? send(200, { sha: s, tree: { sha: c.tree }, parents: c.parents.map((p) => ({ sha: p })), message: c.message }) : send(404, { message: 'Not Found' });
        }
        case 'get-tree': {
          const s = path.split('/').pop(); const t = trees.get(s);
          if (!t) return send(404, { message: 'Not Found' });
          return send(200, { sha: s, tree: listing(t), truncated: false });
        }
        case 'get-blob': {
          const s = path.split('/').pop(); const t = blobText(s);
          return t === undefined ? send(404, { message: 'Not Found' }) : send(200, { sha: s, encoding: 'base64', content: Buffer.from(t, 'utf8').toString('base64') });
        }
        case 'create-tree': {
          const base = trees.get(body?.base_tree);
          if (!base) return send(422, { message: 'base_tree not found' });
          const entries = new Map(base);
          for (const e of body.tree ?? []) {
            if ('content' in e && 'sha' in e) return send(422, { message: 'content and sha together' });
            if (e.sha === null) { if (!entries.has(e.path)) return send(422, { message: 'path not in tree' }); entries.delete(e.path); continue; }
            const s = blobSha(e.content); blobs.set(s, e.content); entries.set(e.path, { mode: e.mode, type: 'blob', sha: s });
          }
          return send(201, { sha: putTree(entries) });
        }
        case 'create-commit': {
          if (!body?.message || !trees.has(body.tree)) return send(422, { message: 'Invalid request' });
          const c = putCommit(body.tree, body.parents ?? [], body.message);
          return send(201, { sha: c, html_url: `https://github.com/mock/repo/commit/${c}` });
        }
        case 'update-ref': {
          const b = decodeURIComponent(path.slice('/git/refs/heads/'.length));
          const cur = refs.get(b);
          if (!cur || !commits.has(body?.sha)) return send(422, { message: 'Reference does not exist' });
          if (body.force !== true && !isAncestor(cur, body.sha)) return send(422, { message: 'Update is not a fast forward' });
          refs.set(b, body.sha);
          return send(200, { ref: `refs/heads/${b}`, object: { type: 'commit', sha: body.sha } });
        }
        default:
          return send(404, { message: 'Not Found' });
      }
    } catch {
      send(500, { message: 'mock failure' });
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  const actual = server.address().port;
  return {
    url: `http://${host}:${actual}`,
    calls,
    push,
    failNext: (op, status) => failures.set(op, status),
    head: () => refs.get(branch),
    headMessage: () => commits.get(refs.get(branch)).message,
    readFile: readFileAt,
    close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(() => resolve()); }),
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const m = await start({ port: Number(process.env.PORT ?? 54323) });
  console.log(`github-mock listening on ${m.url} (head ${m.head()})`);
}
