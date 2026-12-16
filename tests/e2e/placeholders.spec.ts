// No screen may ever show a raw "{name}" placeholder: in visible text, labels, placeholders,
// titles or alt text. Visits every screen as the owner, the Agents page, and the public screens.
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/fixtures.ts';

const RAW = /\{[A-Za-z_]\w*\}/;

async function leftovers(page: Page): Promise<string[]> {
  return page.evaluate((src: string) => {
    const re = new RegExp(src);
    const out: string[] = [];
    const text = document.body.innerText;
    for (const line of text.split('\n')) if (re.test(line)) out.push(`text: ${line}`);
    for (const node of Array.from(document.querySelectorAll('*'))) {
      for (const a of ['aria-label', 'placeholder', 'title', 'alt', 'value']) {
        const v = node.getAttribute(a);
        if (v && re.test(v)) out.push(`${a}: ${v}`);
      }
    }
    if (re.test(document.title)) out.push(`title: ${document.title}`);
    return out;
  }, RAW.source);
}

async function check(page: Page, url: string, ready: () => Promise<void>) {
  await page.goto(url);
  await ready();
  await page.waitForLoadState('networkidle');
  expect(await leftovers(page), `raw placeholder on ${url}`).toEqual([]);
}

test.describe('no raw {placeholder} on any screen', () => {
  test('owner screens', async ({ ownerPage: page }) => {
    const main = async () => { await expect(page.locator('main h1').first()).toBeVisible(); };
    for (const url of ['/#deals', '/#favorites', '/#trip', '/#settings', '/#alerts', '/how-it-works.html', '/resources.html']) {
      await check(page, url, main);
    }
    // Trip: wait for the plan so its stop cards are on screen.
    await check(page, '/#trip', async () => { await expect(page.locator('[data-field="trip-total"]').first()).toBeVisible(); });
    await expect(page.locator('[data-field="trip-line"]').first()).toHaveText(/^\d+ × .+: \$\d+\.\d{2}( \(\d+ extra\))?$/);
    // A product's deals and its price history.
    await check(page, '/#favorites', async () => { await expect(page.locator('.list__row').first()).toBeVisible(); });
    await page.getByRole('link', { name: /history/i }).first().click();
    await expect(page.locator('table')).toBeVisible();
    expect(await leftovers(page), 'raw placeholder on price history').toEqual([]);
    await check(page, '/agents.html', async () => { await expect(page.locator('h1').first()).toBeVisible(); });
  });

  test('log-in screens', async ({ anonPage: page }) => {
    for (const url of ['/login.html', '/login.html#signup', '/login.html#reset']) {
      await check(page, url, async () => { await expect(page.locator('h1').first()).toBeVisible(); });
    }
  });
});
