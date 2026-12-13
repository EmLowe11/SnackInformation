// Phone layout: no sideways scroll at 320, 390 and Pixel 7, light and dark; axe on key screens.
import { test, expect } from './helpers/fixtures.ts';
import { expectNoHorizontalScroll } from './helpers/layout.ts';
import { axeViolations } from './helpers/axe.ts';

const APP = ['/#deals', '/#favorites', '/#trip', '/#settings', '/#alerts', '/agents.html'];
const PUBLIC = ['/how-it-works.html', '/resources.html', '/login.html', '/login.html#signup'];

test.describe('phone layout @layout', () => {
  for (const path of APP) {
    test(`no sideways scroll: ${path} @layout`, async ({ ownerPage: page }) => {
      await page.goto(path);
      await page.locator('main h1').first().waitFor();
      await page.waitForLoadState('networkidle');
      await expectNoHorizontalScroll(page);
    });
  }
  for (const path of PUBLIC) {
    test(`no sideways scroll: ${path} @layout`, async ({ anonPage: page }) => {
      await page.goto(path);
      await page.locator('main h1').first().waitFor();
      await expectNoHorizontalScroll(page);
    });
  }
  test('deals screen has no serious accessibility problems @layout', async ({ ownerPage: page }) => {
    await page.goto('/#deals');
    await page.locator('article.deal-card').first().waitFor();
    const v = (await axeViolations(page)).filter((x) => x.impact === 'critical' || x.impact === 'serious');
    expect(v, JSON.stringify(v, null, 1)).toEqual([]);
  });
  test('log-in screen has no serious accessibility problems @layout', async ({ anonPage: page }) => {
    await page.goto('/login.html');
    await page.locator('main h1').waitFor();
    const v = (await axeViolations(page)).filter((x) => x.impact === 'critical' || x.impact === 'serious');
    expect(v, JSON.stringify(v, null, 1)).toEqual([]);
  });
});
