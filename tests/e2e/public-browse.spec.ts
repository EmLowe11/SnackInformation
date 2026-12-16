// Public browsing (PUBLIC_BROWSE=true on the server). One spec for both modes:
//   E2E_PUBLIC_BROWSE=1  runs the ON tests (server started with PUBLIC_BROWSE=true)
//   unset                runs the OFF tests (server started without it: the app stays owner-only)
import { test, expect } from './helpers/fixtures.ts';
import { apiAs } from './helpers/auth.ts';
import { mockUrls } from './helpers/env.ts';

const ON = process.env.E2E_PUBLIC_BROWSE === '1';
const BANNED = /vendPriceCents|targetCostHc|"profit|"margin|evidence|enteredBy|confirmedBy|jobId|couponCents|purchaseTaxCents|"source"/;

type Calls = unknown[];
async function mockCalls(url: string): Promise<number> {
  const r = await fetch(`${url}/__mock/calls`);
  const body = (await r.json()) as Calls;
  return Array.isArray(body) ? body.length : 0;
}

// Routes that belong to the owner. [method, path, body]
const OWNER_ROUTES: Array<[string, string, unknown?]> = [
  ['GET', '/api/deals'], ['GET', '/api/settings'], ['GET', '/api/favorites'], ['GET', '/api/history/x'],
  ['GET', '/api/alerts'], ['POST', '/api/trip', { items: [] }], ['GET', '/api/agents'], ['GET', '/api/proposals'],
  ['GET', '/api/usage'], ['POST', '/api/agents/x/chat', { message: 'hi' }],
];

test.describe('public browsing ON', () => {
  test.skip(!ON, 'server is not running with PUBLIC_BROWSE=true');

  test('status says enabled', async ({ anonPage: page, baseURL }) => {
    const r = await apiAs<{ enabled: boolean }>(page.context(), baseURL!, '/api/public/status');
    expect(r.status).toBe(200);
    expect(r.data).toEqual({ enabled: true });
  });

  test('anonymous visitor sees deal cards with cost per unit and Buy, and nothing owner-only', async ({ anonPage: page }) => {
    await page.goto('/');
    await expect(page).not.toHaveURL(/login\.html/);
    await expect(page.locator('[data-field="public-banner"]')).toBeVisible();
    const cards = page.locator('article.deal-card');
    await cards.first().waitFor();
    expect(await cards.count()).toBeGreaterThan(0);
    const first = cards.first();
    await expect(first.locator('[data-field="cpu"]')).toHaveText(/^\$0\.\d{4}$/);
    await expect(first.getByRole('link', { name: /store page/i })).toHaveAttribute('href', /^https:\/\//);
    await expect(first.getByRole('link', { name: /see this product/i })).toBeVisible();
    // nothing the owner keeps private
    await expect(page.locator('[data-field="profit"], [data-field="margin"]')).toHaveCount(0);
    await expect(page.locator('select#machine, #machine')).toHaveCount(0);
    await expect(page.locator('.fab, [class*="fab"]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /favorite|watch|add to/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /history/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /confirm/i })).toHaveCount(0);
    await expect(page.getByText(/profit|margin/i)).toHaveCount(0);
    await expect(page.locator('#tabs [role="tab"], #tabs a')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^agents$/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /log in/i }).first()).toBeVisible();
  });

  test('product detail view works from a card and by direct link', async ({ anonPage: page }) => {
    await page.goto('/');
    await page.locator('article.deal-card').first().waitFor();
    await page.locator('article.deal-card').first().getByRole('link', { name: /see this product/i }).click();
    await expect(page).toHaveURL(/#product\//);
    await expect(page.locator('main h1')).not.toHaveText(/^$/);
    await expect(page.locator('article.deal-card').first()).toBeVisible();
    await expect(page.locator('[data-field="profit"]')).toHaveCount(0);
    const url = page.url();
    await page.goto('about:blank');
    await page.goto(url);
    await expect(page.locator('article.deal-card').first()).toBeVisible();
    await page.goto('/#product/does-not-exist');
    await expect(page.getByRole('alert')).toBeVisible();
  });

  test('How it works and Resources open without signing in', async ({ anonPage: page }) => {
    for (const path of ['/how-it-works.html', '/resources.html']) {
      await page.goto(path);
      await expect(page).toHaveURL(new RegExp(path.replace('.', '\\.')));
      await expect(page.locator('main h1')).toBeVisible();
    }
  });

  test('public JSON holds no owner-only field', async ({ anonPage: page, baseURL }) => {
    const deals = await apiAs<{ deals: Array<{ productId: string }> }>(page.context(), baseURL!, '/api/public/deals');
    expect(deals.status).toBe(200);
    expect(deals.data.deals.length).toBeGreaterThan(0);
    expect(deals.text).not.toMatch(BANNED);
    const id = deals.data.deals[0]!.productId;
    const one = await apiAs(page.context(), baseURL!, `/api/public/products/${id}`);
    expect(one.status).toBe(200);
    expect(one.text).not.toMatch(BANNED);
    const search = await apiAs(page.context(), baseURL!, '/api/public/products?q=a');
    expect(search.status).toBe(200);
    expect(search.text).not.toMatch(BANNED);
    const filtered = await apiAs<{ deals: Array<{ productId: string }> }>(page.context(), baseURL!, `/api/public/deals?productId=${id}`);
    expect(filtered.data.deals.every((d) => d.productId === id)).toBe(true);
    // hostile input
    expect((await apiAs(page.context(), baseURL!, '/api/public/deals?productId=../settings')).status).toBe(400);
    expect((await apiAs(page.context(), baseURL!, '/api/public/products/..%2Fsettings')).status).toBe(404);
    expect((await apiAs(page.context(), baseURL!, '/api/public/products/nope')).status).toBe(404);
    // read-only
    for (const method of ['POST', 'PUT', 'DELETE', 'PATCH']) {
      expect((await apiAs(page.context(), baseURL!, '/api/public/deals', { method, body: {} })).status, method).toBeGreaterThanOrEqual(400);
    }
  });

  test('owner routes still refuse anonymous (401) and a plain user (403)', async ({ anonPage, userPage, baseURL }) => {
    for (const [method, path, body] of OWNER_ROUTES) {
      const a = await apiAs(anonPage.context(), baseURL!, path, { method, body });
      expect(a.status, `anon ${method} ${path}`).toBe(401);
      const u = await apiAs(userPage.context(), baseURL!, path, { method, body });
      expect(u.status, `user ${method} ${path}`).toBe(403);
    }
  });

  test('a signed-in user without a role sees public mode', async ({ userPage: page }) => {
    await page.goto('/');
    await expect(page.locator('[data-field="public-banner"]')).toBeVisible();
    await page.locator('article.deal-card').first().waitFor();
    await expect(page.locator('[data-field="profit"], #machine')).toHaveCount(0);
    await expect(page.getByRole('link', { name: /^agents$/i })).toHaveCount(0);
  });

  test('hash links to owner screens do not show them', async ({ anonPage: page }) => {
    for (const hash of ['#settings', '#favorites', '#trip', '#alerts', '#history/x', '#deals/x', '#agents', '#mfa']) {
      await page.goto('/');
      await page.locator('article.deal-card').first().waitFor();
      await page.goto(`/${hash}`);
      await page.reload();
      await page.locator('article.deal-card').first().waitFor();
      await expect(page.locator('main h1'), hash).toHaveText(/deals/i);
      await expect(page.locator('#machine, [data-field="profit"], form[data-form="settings"]'), hash).toHaveCount(0);
    }
  });

  test('the Agents page shows no agent cards to visitors', async ({ anonPage, userPage }) => {
    for (const page of [anonPage, userPage]) {
      await page.goto('/agents.html');
      await page.waitForLoadState('networkidle');
      await expect(page.locator('.agent-card')).toHaveCount(0);
    }
  });

  test('browsing never calls Claude or GitHub', async ({ anonPage: page, userPage, baseURL }) => {
    const before = [await mockCalls(mockUrls.anthropic), await mockCalls(mockUrls.github)];
    await page.goto('/');
    await page.locator('article.deal-card').first().waitFor();
    await page.locator('#q').fill('a');
    await page.waitForTimeout(600);
    await page.locator('article.deal-card').first().getByRole('link', { name: /see this product/i }).click();
    await page.goto('/how-it-works.html');
    await page.goto('/agents.html');
    await userPage.goto('/');
    await userPage.locator('article.deal-card').first().waitFor();
    await apiAs(page.context(), baseURL!, '/api/public/deals');
    expect([await mockCalls(mockUrls.anthropic), await mockCalls(mockUrls.github)]).toEqual(before);
  });

  test('anonymous browsing makes no request to an owner route', async ({ anonPage: page }) => {
    const hit: string[] = [];
    page.on('request', (r) => { const p = new URL(r.url()).pathname; if (p.startsWith('/api/') && !p.startsWith('/api/public/') && p !== '/api/me' && p !== '/api/auth/refresh') hit.push(`${r.method()} ${p}`); });
    // /api/me and the quiet token refresh (api() tries it on a 401) are the only calls outside /api/public.
    await page.goto('/');
    await page.locator('article.deal-card').first().waitFor();
    await page.locator('article.deal-card').first().getByRole('link', { name: /see this product/i }).click();
    await page.waitForLoadState('networkidle');
    expect(hit).toEqual([]);
  });

  test('owner data saved on the phone is gone once the session expires and the phone goes offline', async ({ ownerPage: page }) => {
    const ctx = page.context();
    await page.goto('/#deals');
    await page.locator('article.deal-card').first().waitFor();
    await expect(page.locator('[data-field="profit"]').first()).toBeVisible();
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload(); // controlled by the service worker, which saves /api/deals
    await page.locator('[data-field="profit"]').first().waitFor();
    const saved = () => page.evaluate(async () => {
      const keys = await caches.keys();
      let n = 0;
      for (const k of keys) n += (await (await caches.open(k)).keys()).filter((r) => /\/api\/(deals|favorites|history)/.test(r.url)).length;
      return n;
    });
    expect(await saved(), 'the owner list was saved for offline use').toBeGreaterThan(0);

    await ctx.clearCookies(); // the session has expired
    await page.reload();
    await expect(page.locator('[data-field="public-banner"]')).toBeVisible();
    await page.locator('article.deal-card').first().waitFor();
    await expect(page.locator('[data-field="profit"], #machine')).toHaveCount(0);
    await expect.poll(saved, { message: 'public mode cleared the saved owner data' }).toBe(0);

    await ctx.setOffline(true);
    try {
      await page.reload();
      await page.waitForLoadState('domcontentloaded');
      await page.waitForTimeout(500);
      await expect(page.locator('[data-field="profit"], [data-field="margin"], #machine')).toHaveCount(0);
      await expect(page.getByText(/profit|margin/i)).toHaveCount(0);
      expect(await saved()).toBe(0);
    } finally {
      await ctx.setOffline(false);
    }
  });

  test('the owner still gets the full app', async ({ ownerPage: page }) => {
    await page.goto('/');
    await expect(page.getByRole('link', { name: /agents/i }).first()).toBeVisible();
    await page.locator('article.deal-card').first().waitFor();
    await expect(page.locator('[data-field="public-banner"]')).toHaveCount(0);
    await expect(page.locator('[data-field="profit"]').first()).toBeVisible();
    await expect(page.locator('#tabs a, #tabs [role="tab"]').first()).toBeVisible();
    await expect(page.locator('#machine')).toBeVisible();
    await page.goto('/agents.html');
    await expect(page.locator('.agent-card').first()).toBeVisible();
  });
});

test.describe('public browsing OFF (owner-only, as before)', () => {
  test.skip(ON, 'server is running with PUBLIC_BROWSE=true');

  test('status says disabled and the data routes are 404', async ({ anonPage: page, baseURL }) => {
    const s = await apiAs(page.context(), baseURL!, '/api/public/status');
    expect(s.status).toBe(200);
    expect(s.data).toEqual({ enabled: false });
    for (const path of ['/api/public/deals', '/api/public/products', '/api/public/products/x', '/api/public/deals?productId=x']) {
      expect((await apiAs(page.context(), baseURL!, path)).status, path).toBe(404);
    }
  });

  test('anonymous visitors still go to the log-in page', async ({ anonPage: page }) => {
    await page.goto('/');
    await expect(page).toHaveURL(/\/login\.html/);
    await expect(page.locator('[data-field="public-banner"]')).toHaveCount(0);
  });

  test('a plain user still sees no access', async ({ userPage: page, baseURL }) => {
    await page.goto('/');
    await expect(page.locator('main h1')).toBeVisible();
    await expect(page.locator('article.deal-card')).toHaveCount(0);
    await expect(page.locator('[data-field="public-banner"]')).toHaveCount(0);
    for (const [method, path, body] of OWNER_ROUTES) {
      expect((await apiAs(page.context(), baseURL!, path, { method, body })).status, `${method} ${path}`).toBe(403);
    }
  });

  test('anonymous owner routes are 401', async ({ anonPage: page, baseURL }) => {
    for (const [method, path, body] of OWNER_ROUTES) {
      expect((await apiAs(page.context(), baseURL!, path, { method, body })).status, `${method} ${path}`).toBe(401);
    }
  });
});
