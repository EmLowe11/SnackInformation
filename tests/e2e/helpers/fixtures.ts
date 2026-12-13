// The `test` every e2e spec imports:  import { test, expect } from './helpers/fixtures.ts';
//
//   ownerPage  a page signed in as owner@example.test (super_admin, authenticator step done, aal2)
//   userPage   a page signed in as user@example.test  (role user, aal1)
//   anonPage   a page with no session
//   page       the built-in page, now also failing on page errors and CSP violations
//
// Each page opens in a fresh context with the project's device settings (phone size, locale ...).
// The login happens once per worker, and the cookies are reused (tokens last an hour).
// A test that logs out or changes the session must make its own context with `login()`.
import { test as base, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { login, type Who } from './auth.ts';

type StorageState = Awaited<ReturnType<BrowserContext['storageState']>>;

export type ConsoleProblem = { kind: 'pageerror' | 'console' | 'csp'; text: string };

/**
 * Which browser messages fail a test. Page errors and CSP violations always do. Other
 * console.error lines do too, unless the test allows them. "Failed to load resource" lines are
 * ignored (the test should assert the HTTP status it expects instead).
 */
export function classifyConsole(type: string, text: string): ConsoleProblem | null {
  if (/Content Security Policy|Refused to (execute|apply|load|connect|frame|create a worker)/i.test(text)) {
    return { kind: 'csp', text };
  }
  if (type !== 'error') return null;
  if (/^Failed to load resource/i.test(text)) return null;
  return { kind: 'console', text };
}

export function watchContext(context: BrowserContext, allowed: RegExp[] = []): { problems: ConsoleProblem[] } {
  const problems: ConsoleProblem[] = [];
  const attach = (p: Page) => {
    p.on('pageerror', (err) => problems.push({ kind: 'pageerror', text: err.message }));
    p.on('console', (msg) => {
      const found = classifyConsole(msg.type(), msg.text());
      if (found && !allowed.some((re) => re.test(found.text))) problems.push(found);
    });
  };
  context.pages().forEach(attach);
  context.on('page', attach);
  return { problems };
}

function signedInState(
  sessions: Map<string, Promise<StorageState>>,
  browser: Browser,
  baseURL: string,
  who: Who,
): Promise<StorageState> {
  const key = `${who}@${baseURL}`;
  if (!sessions.has(key)) sessions.set(key, loginOnce(browser, baseURL, who));
  return sessions.get(key)!;
}

async function loginOnce(browser: Browser, baseURL: string, who: Who): Promise<StorageState> {
  const context = await browser.newContext({ baseURL });
  try {
    await login(context, baseURL, who);
    return await context.storageState();
  } finally {
    await context.close();
  }
}

type Fixtures = {
  /** Regexes of console.error text this test accepts. Set with test.use({ allowedConsole: [/.../] }). */
  allowedConsole: RegExp[];
  ownerPage: Page;
  userPage: Page;
  anonPage: Page;
};
// One login per worker and role: worker fixtures can't read baseURL, so the cache is keyed by it.
type WorkerFixtures = { sessions: Map<string, Promise<StorageState>> };

export const test = base.extend<Fixtures, WorkerFixtures>({
  allowedConsole: [[], { option: true }],

  sessions: [async ({}, use) => use(new Map()), { scope: 'worker' }],

  page: async ({ page, context, allowedConsole }, use) => {
    const watch = watchContext(context, allowedConsole);
    await use(page);
    expect(watch.problems, 'browser errors during the test').toEqual([]);
  },

  ownerPage: async ({ browser, baseURL, sessions, allowedConsole, viewport, isMobile, hasTouch, colorScheme, userAgent }, use) => {
    const storageState = await signedInState(sessions, browser, baseURL!, 'owner');
    const context = await browser.newContext({ baseURL, storageState, viewport, isMobile, hasTouch, colorScheme, userAgent });
    const watch = watchContext(context, allowedConsole);
    await use(await context.newPage());
    await context.close();
    expect(watch.problems, 'browser errors during the test (owner)').toEqual([]);
  },

  userPage: async ({ browser, baseURL, sessions, allowedConsole, viewport, isMobile, hasTouch, colorScheme, userAgent }, use) => {
    const storageState = await signedInState(sessions, browser, baseURL!, 'user');
    const context = await browser.newContext({ baseURL, storageState, viewport, isMobile, hasTouch, colorScheme, userAgent });
    const watch = watchContext(context, allowedConsole);
    await use(await context.newPage());
    await context.close();
    expect(watch.problems, 'browser errors during the test (user)').toEqual([]);
  },

  anonPage: async ({ browser, baseURL, allowedConsole, viewport, isMobile, hasTouch, colorScheme, userAgent }, use) => {
    const context = await browser.newContext({ baseURL, viewport, isMobile, hasTouch, colorScheme, userAgent });
    const watch = watchContext(context, allowedConsole);
    await use(await context.newPage());
    await context.close();
    expect(watch.problems, 'browser errors during the test (anonymous)').toEqual([]);
  },
});

export { expect };
