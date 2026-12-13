// Phone-layout checks: no sideways scroll, tap targets, 200% text.
import { expect, type Page } from '@playwright/test';

/**
 * Pixels by which the page is wider than the window (0 means no horizontal scroll).
 *
 * Measured against the viewport Playwright set, NOT window.innerWidth: with `isMobile` Chromium
 * grows the layout viewport to fit wide content (innerWidth became 916 on a 390 px phone in the
 * self-test), so an innerWidth check would pass every overflowing page.
 */
export async function horizontalOverflow(page: Page): Promise<number> {
  const width = page.viewportSize()?.width;
  return page.evaluate((viewportWidth) => {
    const el = document.documentElement;
    const window_ = viewportWidth ?? Math.min(el.clientWidth, window.innerWidth);
    return Math.max(0, Math.max(el.scrollWidth, document.body?.scrollWidth ?? 0) - window_);
  }, width);
}

export async function expectNoHorizontalScroll(page: Page): Promise<void> {
  const over = await horizontalOverflow(page);
  expect(over, `page is ${over}px wider than the ${page.viewportSize()?.width}px screen: ${page.url()}`).toBeLessThanOrEqual(1);
}

export type SmallTarget = { selector: string; name: string; width: number; height: number };

/**
 * Visible controls smaller than `min` CSS px in either direction. WCAG 2.5.8 needs 24; this
 * team aims for 44 (Apple HIG, one-handed use). Links inside a sentence are exempt (WCAG),
 * as are controls that are visually hidden for screen readers only.
 */
export async function smallTargets(page: Page, min = 44): Promise<SmallTarget[]> {
  return page.evaluate((limit) => {
    const sel = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=link], [role=menuitem], [role=switch], [role=checkbox], [role=radio]';
    const out: Array<{ selector: string; name: string; width: number; height: number }> = [];
    const describe = (el: Element) => {
      const id = el.id ? `#${el.id}` : '';
      const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
      return `${el.tagName.toLowerCase()}${id}${cls}`;
    };
    for (const el of document.querySelectorAll(sel)) {
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      // visually-hidden-for-screen-readers pattern: 1px clip boxes
      if (rect.width <= 1 && rect.height <= 1) continue;
      // inline link inside running text
      if (el.tagName === 'A' && style.display === 'inline') {
        const p = el.parentElement;
        if (p && /^(P|LI|SPAN|DD|TD|SMALL|EM|STRONG)$/.test(p.tagName) && (p.textContent ?? '').trim() !== (el.textContent ?? '').trim()) continue;
      }
      if (rect.width + 0.5 < limit || rect.height + 0.5 < limit) {
        out.push({
          selector: describe(el),
          name: (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().slice(0, 40),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
        });
      }
    }
    return out;
  }, min);
}

export async function expectTapTargets(page: Page, min = 44): Promise<void> {
  const small = await smallTargets(page, min);
  expect(small, `controls under ${min}x${min} CSS px on ${page.url()}`).toEqual([]);
}

/**
 * Scale the text to 200% by setting the root font size (what a larger text setting does in
 * rem-based CSS). Uses el.style, which the app's CSP allows. Returns a function that undoes it.
 */
export async function setTextScale(page: Page, scale: number): Promise<() => Promise<void>> {
  await page.evaluate((s) => {
    document.documentElement.style.fontSize = `${s * 100}%`;
  }, scale);
  return async () => {
    await page.evaluate(() => {
      document.documentElement.style.removeProperty('font-size');
    });
  };
}
