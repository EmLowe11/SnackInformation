// Serves ./app on localhost (a secure context), loads it in Chromium with
// Playwright, then goes offline and reloads: the shell and the last prices
// must still show. It also proves the privacy rules for the data cache:
//   - /api/me and /api/auth/* are never cached (and neither are other private routes)
//   - a 401, a 500 and a no-store response are never cached
//   - a 401 on any /api/ response (GET or POST) empties the data cache
//   - logout (page message, or the logout POST alone) empties it, so offline shows nothing
//   - a request already in flight at logout cannot write into the cache afterwards
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
const state = { authed: true, catalogFail: false, logoutCalls: 0, slowArrived: null, release: null };
const json = (res, code, body, extra = {}) => {
  res.writeHead(code, { 'content-type': 'application/json', ...extra });
  res.end(JSON.stringify(body));
};
const server = createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const path = u.pathname;
  if (path.startsWith('/api/')) {
    if (req.method === 'POST' && path === '/api/auth/logout') {
      state.logoutCalls++; state.authed = false;
      res.writeHead(204); return res.end();
    }
    if (!state.authed) return json(res, 401, { error: 'unauthorized' });
    if (path === '/api/prices') {
      if (u.searchParams.has('slow')) {                     // held open until the test releases it
        await new Promise((r) => { state.release = r; state.slowArrived(); });
      }
      return json(res, 200, { count: 3, checkedAt: '2026-12-13T15:00:00Z' });
    }
    if (path === '/api/catalog') return state.catalogFail ? json(res, 500, { error: 'boom' }) : json(res, 200, { items: 2 });
    if (path === '/api/history') return json(res, 200, { points: 5 }, { 'cache-control': 'no-store' });
    return json(res, 200, { ok: true, path });              // /api/me, /api/auth/confirm, /api/agents, POSTs
  }
  const file = path === '/' ? '/index.html' : path;
  try {
    const body = await readFile(new URL('./app' + file, import.meta.url));
    res.writeHead(200, { 'content-type': types[file.slice(file.lastIndexOf('.'))] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const page = await context.newPage();

  // Page-side helpers: what the app would see.
  const get = (url, init) => page.evaluate(async ([u, i]) => {
    try {
      const r = await fetch(u, i);
      return { status: r.status, fromCache: r.headers.get('x-from-cache') === '1' };
    } catch { return { failed: true }; }
  }, [url, init]);
  const keys = () => page.evaluate(async () => (await caches.has('data-v2'))
    ? (await (await caches.open('data-v2')).keys()).map((r) => new URL(r.url).pathname).sort()
    : []);
  const tell = (type) => page.evaluate(async (t) => {        // same handshake as app.js
    const sw = (await navigator.serviceWorker.ready).active;
    await new Promise((resolve) => {
      const ch = new MessageChannel(); ch.port1.onmessage = resolve; sw.postMessage({ type: t }, [ch.port2]);
    });
  }, type);
  const populate = async () => {
    state.authed = true;
    assert.equal((await get('/api/prices')).status, 200);
    assert.deepEqual(await keys(), ['/api/prices']);
  };

  // 1. Basic offline behavior (unchanged requirement).
  await page.goto(base + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                      // now controlled by the service worker
  await assert.doesNotReject(page.getByText('3 prices').waitFor());
  await context.setOffline(true);
  await page.reload();
  const text = await page.locator('#status').textContent({ timeout: 5000 });
  assert.match(text, /3 prices \(offline copy from 2026-12-13T15:00:00Z\)/);
  await context.setOffline(false);
  console.log('PASS offline copy:', text);

  // 2. What is and is not cached. The only entry so far is /api/prices.
  for (const p of ['/api/me', '/api/auth/confirm', '/api/auth/refresh', '/api/agents', '/api/history']) {
    assert.equal((await get(p)).status, 200, p);
  }
  assert.deepEqual(await keys(), ['/api/prices'], '/api/me, /api/auth/*, other private routes and no-store are never cached');
  state.catalogFail = true;
  assert.equal((await get('/api/catalog')).status, 500);
  assert.deepEqual(await keys(), ['/api/prices'], 'a 500 is not cached');
  state.catalogFail = false;
  assert.equal((await get('/api/catalog')).status, 200);
  assert.deepEqual(await keys(), ['/api/catalog', '/api/prices'], 'a 200 on an allowed route is cached');
  await context.setOffline(true);
  for (const p of ['/api/me', '/api/auth/confirm', '/api/agents', '/api/history']) {
    assert.deepEqual(await get(p), { failed: true }, `${p} offline has no saved copy`);
  }
  assert.deepEqual(await get('/api/prices'), { status: 200, fromCache: true });
  await context.setOffline(false);
  console.log('PASS never cached: /api/me, /api/auth/*, private routes, 500, no-store');

  // 3. A 401 is never cached, and it empties the cache (GET on a data route, GET /api/me, and a POST).
  state.authed = false;
  assert.equal((await get('/api/prices')).status, 401);
  assert.deepEqual(await keys(), [], '401 on /api/prices empties the cache and is not stored');
  await context.setOffline(true);
  assert.deepEqual(await get('/api/prices'), { failed: true }, 'offline after a 401: no data');
  await context.setOffline(false);

  await populate();
  state.authed = false;
  assert.equal((await get('/api/me')).status, 401);
  assert.deepEqual(await keys(), [], '401 on /api/me empties the cache');

  await populate();
  state.authed = false;
  assert.equal((await get('/api/proposals', { method: 'POST' })).status, 401);
  assert.deepEqual(await keys(), [], '401 on a POST empties the cache');
  console.log('PASS 401 is never cached and clears the cache');

  // 4. Logout and login messages from the page empty the cache; offline then shows nothing.
  await populate();
  await tell('logout');
  assert.deepEqual(await keys(), [], 'logout message empties the cache');
  await context.setOffline(true);
  assert.deepEqual(await get('/api/prices'), { failed: true }, 'after logout, offline: cached data is gone');
  await context.setOffline(false);
  await populate();
  await tell('login');
  assert.deepEqual(await keys(), [], 'login message empties the cache (another person may sign in)');
  console.log('PASS logout/login message clears the cache');

  // 5. The logout POST alone also clears it (backup if the page never sends the message).
  await populate();
  assert.equal((await get('/api/auth/logout', { method: 'POST' })).status, 204);
  assert.deepEqual(await keys(), [], 'POST /api/auth/logout empties the cache by itself');
  state.logoutCalls = 0;

  // 6. A request in flight at logout cannot repopulate the cache.
  state.authed = true;
  const arrived = new Promise((r) => { state.slowArrived = r; });
  const slow = get('/api/prices?slow=1');
  await arrived;
  await tell('logout');
  state.release();
  assert.equal((await slow).status, 200);
  assert.deepEqual(await keys(), [], 'an in-flight response must not be stored after logout');
  console.log('PASS in-flight request does not repopulate after logout');

  // 7. The real button: POST logout, clear, reload. Offline afterwards shows no saved prices.
  await page.goto(base + '/');
  await page.getByText('3 prices').waitFor();
  assert.deepEqual(await keys(), ['/api/prices']);
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByText('Signed out. Log in to see prices.').waitFor();
  assert.equal(state.logoutCalls, 1);
  assert.deepEqual(await keys(), []);
  await context.setOffline(true);
  await page.reload();
  const after = await page.locator('#status').textContent({ timeout: 5000 });
  assert.equal(after, 'Offline and no saved prices yet.');
  await context.setOffline(false);
  console.log('PASS Log out button: offline after logout shows:', after);
} finally {
  await browser.close();
  server.close();
}
console.log('PASS offline-test');
