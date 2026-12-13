// Serves ./app on localhost (a secure context), loads it in Chromium with
// Playwright, then goes offline and reloads: the shell and the last prices
// must still show.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const types = { '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json' };
const server = createServer(async (req, res) => {
  const path = new URL(req.url, 'http://x').pathname;
  if (path === '/api/prices') {
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify({ count: 3, checkedAt: '2026-12-13T15:00:00Z' }));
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
  await page.goto(base + '/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();                                    // now controlled by the service worker
  await assert.doesNotReject(page.getByText('3 prices').waitFor());
  await context.setOffline(true);
  await page.reload();
  const text = await page.locator('#status').textContent({ timeout: 5000 });
  assert.match(text, /3 prices \(offline copy from 2026-12-13T15:00:00Z\)/);
  console.log('PASS offline-test:', text);
} finally {
  await browser.close();
  server.close();
}
