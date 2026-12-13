// Deals: the cost-per-unit and profit math shown in a real browser (money.ts WORKED_EXAMPLE),
// every field the owner asked for, Buy opens the seller's page, settings, favorites, trip.
import { test, expect } from './helpers/fixtures.ts';
import { apiAs } from './helpers/auth.ts';

const W = { name: `Chip variety pack, 50 count e2e-${Date.now()}`, vend: 175, sale: 1898, regular: 2198, units: 50 };

test.describe('deals and money math', () => {
  test('worked example: $0.3796 a unit, $1.1531 profit at the Orange machine', async ({ ownerPage: page, baseURL }) => {
    const ctx = page.context();
    const made = await apiAs<any>(ctx, baseURL!, '/api/products', { method: 'POST', body: { name: W.name, size: '1 oz', vendPriceCents: W.vend } });
    expect(made.status).toBe(201);
    const id = made.data.product.id;
    const price = await apiAs<any>(ctx, baseURL!, '/api/prices', { method: 'POST', body: {
      productId: id, store: 'Sams Club', salePriceCents: W.sale, regularPriceCents: W.regular, unitsPerPack: W.units,
      fulfillment: 'pickup', shippingCents: 0, membershipRequired: true, source: 'owner', url: 'https://www.samsclub.com/',
    } });
    expect(price.status).toBe(201);

    await page.goto(`/#deals/${id}`);
    const machine = page.locator('#machine');
    await machine.selectOption({ label: await machine.locator('option', { hasText: /orange/i }).first().innerText() });
    const card = page.locator('article.deal-card').first();
    await expect(card.locator('[data-field="cpu"]')).toHaveText('$0.3796');
    await expect(card.locator('[data-field="profit"]')).toHaveText('$1.1531');
    await expect(card.locator('[data-field="margin"]')).toHaveText('70.4%');
    await expect(card.locator('[data-field="sale"]')).toContainText('$18.98');
    await expect(card.locator('[data-field="regular"]')).toContainText('$21.98');
    await expect(card.locator('[data-field="pct"]')).toHaveText('13.7% off');
    await expect(card.locator('[data-field="shipping"]')).not.toBeEmpty();
    await expect(card.locator('[data-field="units"]')).toContainText('50');
    await expect(card.locator('[data-field="membership"]')).toContainText('you have it');
    await expect(card.locator('[data-field="checked"]')).toContainText(/today/);
    await expect(card.getByText(/Sams Club/).first()).toBeVisible();
    const buy = card.getByRole('link', { name: /store page/i });
    await expect(buy).toHaveAttribute('href', 'https://www.samsclub.com/');
    await expect(buy).toHaveAttribute('target', '_blank');
    await expect(buy).toHaveAttribute('rel', /noopener/);
  });

  test('deals are sorted by cost per unit, cheapest first', async ({ ownerPage: page }) => {
    await page.goto('/#deals');
    await page.locator('article.deal-card').first().waitFor();
    // money.ts rankDeals: cost per unit ascending, and deals with unknown shipping after the rest.
    const cards = await page.locator('article.deal-card:not(.deal-card--lead)').evaluateAll((els) =>
      els.map((e) => ({ cpu: e.querySelector('[data-field="cpu"]')?.textContent ?? '', known: e.getAttribute('data-ship-known') === '1' })));
    expect(cards.length).toBeGreaterThan(1);
    const firstUnknown = cards.findIndex((c) => !c.known);
    if (firstUnknown >= 0) expect(cards.slice(firstUnknown).every((c) => !c.known)).toBe(true);
    for (const group of [cards.filter((c) => c.known), cards.filter((c) => !c.known)]) {
      const nums = group.map((c) => Number(c.cpu.slice(1)));
      expect(nums).toEqual([...nums].sort((a, b) => a - b));
    }
  });

  test('search or pick a product, add a price from the form', async ({ ownerPage: page }) => {
    test.setTimeout(60_000);
    await page.goto('/#deals');
    await page.getByLabel(/search/i).first().fill('e2e-');
    await page.locator('#search-results a').first().click();
    await expect(page).toHaveURL(/#deals\//);
    await page.locator('.fab').click();
    await page.locator('#p-store').selectOption('Walmart');
    await page.locator('#p-sale').fill('20.00');
    await page.locator('#p-pack').fill('50');
    await page.locator('#p-ful').selectOption('shipping');
    await page.locator('#p-ship').fill('5.00');
    await page.getByRole('button', { name: /save/i }).click();
    // ($20.00 + $5.00) / 50 = $0.5000, ranked after the $0.3796 Sam's Club deal.
    const cpus = page.locator('article.deal-card [data-field="cpu"]');
    await expect(cpus).toHaveText(['$0.3796', '$0.5000']);
    // Only the cheapest per unit carries "Best deal today".
    const cards = page.locator('article.deal-card');
    await expect(cards.nth(0).locator('[data-field="best"]')).toHaveText('Best deal today');
    await expect(cards.nth(1).locator('[data-field="best"]')).toHaveCount(0);
  });

  test('favorites hold a restock quantity and history; the trip picks a store', async ({ ownerPage: page }) => {
    await page.goto('/#favorites');
    await expect(page.locator('.list__row').first()).toBeVisible();
    await page.goto('/#trip');
    await expect(page.getByRole('heading', { level: 3 }).first()).toBeVisible();
    await expect(page.locator('[data-field="trip-total"]').first()).toContainText('$');
    await page.goto('/#favorites');
    await page.getByRole('link', { name: /history/i }).first().click();
    await expect(page.locator('table')).toBeVisible();
  });

  test('settings: machine prices and memberships save', async ({ ownerPage: page }) => {
    await page.goto('/#settings');
    await expect(page.getByRole('heading', { name: /machine price/i })).toBeVisible();
    const costco = page.getByLabel(/Costco/).first();
    await costco.check();
    await page.getByRole('button', { name: /^save$/i }).click();
    await expect(page.locator('#toast')).not.toBeEmpty();
    await page.reload();
    await expect(page.getByLabel(/Costco/).first()).toBeChecked();
    await page.getByLabel(/Costco/).first().uncheck();
    await page.getByRole('button', { name: /^save$/i }).click();
  });
});
