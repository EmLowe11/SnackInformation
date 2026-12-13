// Installable and offline: manifest and icons, and the last saved deals show with no network.
import { test, expect } from './helpers/fixtures.ts';

test('the manifest and icons are served', async ({ anonPage: page, baseURL }) => {
  const r = await page.request.get(new URL('/manifest.webmanifest', baseURL!).href);
  expect(r.ok()).toBe(true);
  const m = await r.json();
  expect(m.display).toBe('standalone');
  for (const icon of m.icons) expect((await page.request.get(new URL(icon.src, baseURL!).href)).ok(), icon.src).toBe(true);
});

test('offline: the last saved deals still show', async ({ ownerPage: page }) => {
  await page.goto('/#deals');
  await page.locator('article.deal-card').first().waitFor();
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload(); // now controlled by the service worker
  await page.locator('article.deal-card').first().waitFor();
  const online = await page.locator('article.deal-card').count();
  await page.context().setOffline(true);
  await page.reload();
  await expect(page.locator('article.deal-card').first()).toBeVisible();
  expect(await page.locator('article.deal-card').count()).toBe(online);
  await expect(page.locator('.banner--offline').first()).toBeVisible();
  await page.context().setOffline(false);
});

test('How it works and Resources are linked in the header and footer', async ({ anonPage: page }) => {
  await page.goto('/how-it-works.html');
  await expect(page.locator('main h1')).toHaveText(/How it works/);
  await expect(page.locator('main section').first()).toBeVisible();
  await page.locator('header').getByRole('link', { name: /resources/i }).click();
  await expect(page.locator('main h1')).toHaveText(/Resources/);
  const links = page.locator('main a[target="_blank"]');
  expect(await links.count()).toBeGreaterThan(10);
  await expect(page.locator('footer').getByRole('link', { name: /how it works/i })).toBeVisible();
  await expect(page.locator('footer')).toContainText(`© ${new Date().getFullYear()} Royal Replenish`);
  await expect(page.locator('footer')).not.toContainText('{year}');
});
