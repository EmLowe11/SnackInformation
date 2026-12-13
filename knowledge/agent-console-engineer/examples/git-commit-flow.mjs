// Commit an owner-approved proposal as ONE commit with the Git Data API.
// fetch is injected; the self-test runs against a fake GitHub that records calls.
const API = 'https://api.github.com';

export async function commitProposal({ owner, repo, branch = 'main', files, message, expectedHeadSha, token, fetchImpl = fetch }) {
  const gh = async (method, path, body) => {
    const res = await fetchImpl(`${API}/repos/${owner}/${repo}${path}`, {
      method,
      headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2026-03-10', ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined
    });
    if (!res.ok) { const e = new Error(`GitHub ${method} ${path} -> ${res.status}`); e.status = res.status; throw e; }
    return res.json();
  };
  const ref = await gh('GET', `/git/ref/heads/${branch}`);
  const headSha = ref.object.sha;
  if (expectedHeadSha && headSha !== expectedHeadSha) {
    const e = new Error('branch moved since the proposal was made; refresh and review again'); e.status = 409; throw e;
  }
  const head = await gh('GET', `/git/commits/${headSha}`);
  const tree = await gh('POST', '/git/trees', {
    base_tree: head.tree.sha,                     // keep every file we don't list
    tree: files.map((f) => f.delete
      ? { path: f.path, mode: '100644', type: 'blob', sha: null } // sha: null deletes
      : { path: f.path, mode: '100644', type: 'blob', content: f.content })
  });
  const commit = await gh('POST', '/git/commits', { message, tree: tree.sha, parents: [headSha] });
  await gh('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: false }); // fast-forward only
  return { commitSha: commit.sha, url: commit.html_url };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const assert = (await import('node:assert/strict')).default;
  const log = [];
  const fake = async (url, init) => {
    const path = url.replace(`${API}/repos/rr/snack`, '');
    const body = init.body ? JSON.parse(init.body) : null;
    log.push({ m: init.method, path, body, h: init.headers });
    const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
    if (init.method === 'GET' && path === '/git/ref/heads/main') return json({ object: { sha: 'head1' } });
    if (init.method === 'GET' && path === '/git/commits/head1') return json({ tree: { sha: 'tree1' } });
    if (path === '/git/trees') return json({ sha: 'tree2' }, 201);
    if (path === '/git/commits') return json({ sha: 'commit2', html_url: 'https://github.com/rr/snack/commit/commit2' }, 201);
    if (init.method === 'PATCH') return json({ object: { sha: body.sha } });
    return json({ message: 'Not Found' }, 404);
  };
  const out = await commitProposal({ owner: 'rr', repo: 'snack', token: 'test-token', fetchImpl: fake, expectedHeadSha: 'head1', message: 'Copy: shorter empty state',
    files: [{ path: 'src/copy/empty.json', content: '{"title":"No deals yet"}' }, { path: 'src/copy/old.json', delete: true }] });
  assert.equal(out.commitSha, 'commit2');
  assert.deepEqual(log.map((c) => c.m + ' ' + c.path), ['GET /git/ref/heads/main', 'GET /git/commits/head1', 'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/main']);
  assert.equal(log[2].body.base_tree, 'tree1');
  assert.equal(log[2].body.tree[1].sha, null);
  assert.ok(!('content' in log[2].body.tree[1]), 'never sha and content together');
  assert.deepEqual(log[3].body.parents, ['head1']);
  assert.equal(log[4].body.force, false);
  assert.equal(log[0].h['X-GitHub-Api-Version'], '2026-03-10');
  await assert.rejects(commitProposal({ owner: 'rr', repo: 'snack', token: 't', fetchImpl: fake, expectedHeadSha: 'older', message: 'x', files: [] }), (e) => e.status === 409);
  console.log('PASS git-commit-flow', out.url);
}
