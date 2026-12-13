// Runs deal-card.js in a real browser (Playwright + Chromium) with hostile data
// and proves no script runs and no HTML is injected.
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright');

const src = (await readFile(new URL('./deal-card.js', import.meta.url), 'utf8')).replaceAll('export ', '');
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><main id="m"></main>');
  await page.addScriptTag({ content: src + '\nwindow.dealCard = dealCard; window.formatCents = formatCents;' });
  const out = await page.evaluate(() => {
    window.pwned = false;
    const evil = {
      productName: '<img src=x onerror="window.pwned=true">Chips',
      store: '<script>window.pwned=true</script>Costco',
      salePriceCents: 1598, unitsPerPack: 50,
      url: 'javascript:window.pwned=true'
    };
    const card = window.dealCard(document, evil);
    document.getElementById('m').append(card);
    return { imgs: document.querySelectorAll('img').length, scripts: document.querySelectorAll('main script').length,
      links: document.querySelectorAll('a').length, h2: card.querySelector('h2').textContent, p: card.querySelector('p').textContent,
      fmt: [window.formatCents(32), window.formatCents(1598), window.formatCents(123456)] };
  });
  await page.waitForTimeout(100);
  assert.equal(await page.evaluate(() => window.pwned), false);
  assert.equal(out.imgs, 0); assert.equal(out.scripts, 0);
  assert.equal(out.links, 0);                                   // javascript: URL refused
  assert.equal(out.h2, '<img src=x onerror="window.pwned=true">Chips'); // shown as literal text
  assert.equal(out.p, '$15.98 · 32¢ each · <script>window.pwned=true</script>Costco');
  assert.deepEqual(out.fmt, ['32¢', '$15.98', '$1,234.56']);
  console.log('PASS deal-card-test: hostile text rendered as text, no script ran');
} finally { await browser.close(); }
