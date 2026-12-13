// Loads a small screen as an emulated iPhone (in Chromium), runs axe with WCAG
// A/AA tags, and checks tap targets are at least 44x44 CSS px (Apple HIG).
// Needs: playwright and @axe-core/playwright installed where Node can find them.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const require = createRequire(process.env.QA_MODULES ?? import.meta.url);
const { chromium, devices } = require('playwright');
const { default: AxeBuilder } = require('@axe-core/playwright');

const html = (bad) => `<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width, initial-scale=1"><title>Deals</title>
<style>body{font:17px system-ui;margin:16px;background:#fff;color:#1d1d1f} button{min-width:44px;min-height:44px;font:inherit}
.small{min-width:24px;min-height:24px;padding:0} .faint{color:#b0b0b0}</style></head>
<body><main><h1>Deals</h1><ul><li>Variety Pack 50 ct, $15.98 at Sam's Club</li></ul>
<button type="button">Confirm price</button>
${bad ? '<button type="button" class="small"></button><p class="faint">Prices checked today</p>' : '<p>Prices checked today</p>'}
</main></body></html>`;

async function check(page) {
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  const small = await page.$$eval('button, a, [role=button]', (els) => els
    .map((e) => e.getBoundingClientRect()).filter((r) => r.width < 44 || r.height < 44).length);
  return { rules: axe.violations.map((v) => v.id).sort(), small };
}

const browser = await chromium.launch();
try {
  const { defaultBrowserType, ...iphone } = devices['iPhone 13'];
  const context = await browser.newContext({ ...iphone, locale: 'en-US', timezoneId: 'America/New_York' });
  const page = await context.newPage();
  await page.setContent(html(false));
  assert.deepEqual(await check(page), { rules: [], small: 0 });
  await page.setContent(html(true));
  const bad = await check(page);
  assert.deepEqual(bad.rules, ['button-name', 'color-contrast']);
  assert.equal(bad.small, 1);
  console.log('PASS mobile-a11y-check: clean page passes; broken page flags', bad.rules.join(', '), 'and 1 small target');
} finally { await browser.close(); }
