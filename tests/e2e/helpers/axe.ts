// axe-core through @axe-core/playwright. WCAG 2.0/2.1/2.2 A and AA rules, nothing switched off
// unless the test says why.
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

export const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

export type AxeOptions = {
  /** Scan only these selectors. */
  include?: string[];
  /** Skip these selectors (a third-party widget, for example). */
  exclude?: string[];
  /** Turn a rule off. A written reason is required, and it shows up in the test report. */
  disable?: Array<{ rule: string; reason: string }>;
};

export function axeFor(page: Page, opts: AxeOptions = {}): AxeBuilder {
  let builder = new AxeBuilder({ page }).withTags(WCAG_TAGS);
  for (const sel of opts.include ?? []) builder = builder.include(sel);
  for (const sel of opts.exclude ?? []) builder = builder.exclude(sel);
  if (opts.disable?.length) {
    for (const d of opts.disable) {
      if (!d.reason.trim()) throw new Error(`axe rule ${d.rule} is disabled without a reason`);
    }
    builder = builder.disableRules(opts.disable.map((d) => d.rule));
  }
  return builder;
}

export type AxeSummary = { id: string; impact: string | null | undefined; help: string; targets: string[] };

export async function axeViolations(page: Page, opts: AxeOptions = {}): Promise<AxeSummary[]> {
  const results = await axeFor(page, opts).analyze();
  return results.violations.map((v) => ({
    id: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.slice(0, 5).map((n) => n.target.join(' ')),
  }));
}

/** Fails with the rule ids, what they mean and the first targets. Run on every page. */
export async function expectNoAxeViolations(page: Page, opts: AxeOptions = {}): Promise<void> {
  const found = await axeViolations(page, opts);
  expect(found, `axe found ${found.length} problem(s) on ${page.url()}`).toEqual([]);
}
