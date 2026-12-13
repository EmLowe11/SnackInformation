// Who can use what: anonymous → log in; plain user → no access (403 on the API); owner → app and Agents.
import { test, expect } from './helpers/fixtures.ts';
import { apiAs } from './helpers/auth.ts';

test('anonymous visitors are sent to log in', async ({ anonPage: page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/login\.html/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /google/i })).toHaveAttribute('href', '/api/auth/google');
});

test('log in with email, password and the authenticator code', async ({ anonPage: page, baseURL }) => {
  test.setTimeout(75_000);
  const { seededUsers } = await import('./helpers/users.ts');
  const { totpCode, msToNextStep } = await import('./helpers/totp.ts');
  const u = (await seededUsers()).owner;
  await page.goto('/login.html');
  await page.locator('#email').fill(u.email);
  await page.locator('#password').fill(u.password);
  await page.locator('form button[type="submit"]').click();
  await page.locator('#code').waitFor();
  await page.waitForTimeout(msToNextStep() + 300); // a fresh step: earlier tests used the current one
  await page.locator('#code').fill(totpCode(u.totpSecret));
  await page.locator('form button[type="submit"]').click();
  await expect(page).toHaveURL(new URL('/', baseURL!).href);
  await expect(page.getByRole('link', { name: /agents/i }).first()).toBeVisible();
});

test('a plain user sees no access, and the API refuses with 403', async ({ userPage: page, baseURL }) => {
  await page.goto('/');
  await expect(page.locator('main h1')).toBeVisible();
  await expect(page.locator('article.deal-card')).toHaveCount(0);
  for (const path of ['/api/deals', '/api/agents', '/api/proposals', '/api/settings']) {
    const r = await apiAs(page.context(), baseURL!, path);
    expect(r.status, path).toBe(403);
  }
  await page.goto('/agents.html');
  await expect(page.locator('.agent-card')).toHaveCount(0);
});
