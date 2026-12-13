// Self-test of the e2e harness. Needs no app: it starts a tiny stub server that imitates the
// parts of /api/auth/* that the helpers use (shapes are the ASSUMPTION in helpers/auth.ts).
// Run:  npx playwright test --project=harness
// A green run proves the HELPERS work. It says nothing about the real routes.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test as base, expect } from './fixtures.ts';
import { apiAs, login, whoAmI } from './auth.ts';
import { axeFor, axeViolations, expectNoAxeViolations } from './axe.ts';
import { expectNoHorizontalScroll, horizontalOverflow, setTextScale, smallTargets } from './layout.ts';
import { classifyConsole, watchContext } from './fixtures.ts';
import { stubPort } from './env.ts';
import { base32Decode, totpCode } from './totp.ts';
import { seededUsers } from './users.ts';

const ACCESS = '__Host-sb-access';

const page = (title: string, body: string, css = '') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title>` +
  `<style>body{font:1.0625rem system-ui;margin:16px;background:#fff;color:#1d1d1f}button{min-width:44px;min-height:44px;font:inherit}${css}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;

const PAGES: Record<string, string> = {
  '/': page('Deals', '<p>Prices checked today</p><button type="button">Confirm price</button>'),
  '/bad': page('Deals', '<p class="faint">Prices checked today</p><button type="button" class="tiny"></button>', '.faint{color:#b0b0b0}.tiny{min-width:20px;min-height:20px;padding:0}'),
  '/wide': page('Wide', '<div style="width:900px;height:10px;background:#888"></div>'),
  '/targets': page('Targets', '<button type="button" class="s">Small</button><button type="button">Big</button><p>Read the <a href="/">terms of use</a> first.</p>', '.s{min-width:30px;min-height:30px;padding:0}'),
};

// Starts the stub on the harness port, once per worker, before any fixture logs in.
const test = base.extend<object, { stub: void }>({
  stub: [
    async ({}, use) => {
      const users = await seededUsers();
      const sessions = new Map<string, { role: string; aal: string }>();
      const cookieOf = (req: http.IncomingMessage) => /(?:^|;\s*)__Host-sb-access=([^;]+)/.exec(req.headers.cookie ?? '')?.[1];
      const send = (res: http.ServerResponse, status: number, body: unknown, extra: Record<string, string | string[]> = {}) => {
        res.writeHead(status, {
          'content-type': 'application/json',
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          ...extra,
        });
        res.end(JSON.stringify(body));
      };
      const readBody = (req: http.IncomingMessage) =>
        new Promise<Record<string, string>>((resolve) => {
          let raw = '';
          req.on('data', (c) => (raw += c));
          req.on('end', () => {
            try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); }
          });
        });
      const cookie = (token: string) => `${ACCESS}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/`;

      const server = http.createServer(async (req, res) => {
        const url = new URL(req.url ?? '/', `http://localhost:${stubPort}`);
        if (req.method === 'GET' && PAGES[url.pathname]) {
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
          return void res.end(PAGES[url.pathname]);
        }
        if (req.method === 'GET' && url.pathname === '/csp') {
          // inline style is not allowed by this policy, like the real app's CSP
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'self'" });
          return void res.end('<!doctype html><html lang="en"><title>csp</title><body><p style="color:red">hi</p></body></html>');
        }
        if (req.method === 'GET' && url.pathname === '/api/me') {
          const s = sessions.get(cookieOf(req) ?? '');
          return s ? send(res, 200, { id: '00000000-0000-4000-8000-000000000001', ...s }) : send(res, 401, { error: 'unauthorized' });
        }
        if (req.method === 'POST') {
          if (req.headers.origin !== `http://localhost:${stubPort}`) return send(res, 403, { error: 'bad_origin' });
          const body = await readBody(req);
          if (url.pathname === '/api/auth/login') {
            const who = (['owner', 'user'] as const).find((k) => users[k].email === body.email && users[k].password === body.password);
            if (!who) return send(res, 401, { error: 'invalid_credentials' });
            const token = `${who}-${sessions.size + 1}`;
            sessions.set(token, { role: who === 'owner' ? 'super_admin' : 'user', aal: 'aal1' });
            return send(res, 200, { ok: true }, { 'set-cookie': cookie(token) });
          }
          if (url.pathname === '/api/auth/mfa/verify') {
            const token = cookieOf(req) ?? '';
            const s = sessions.get(token);
            if (!s || s.role !== 'super_admin') return send(res, 401, { error: 'unauthorized' });
            const ok = [-1, 0, 1].some((o) => totpCode(users.owner.totpSecret, { stepOffset: o }) === body.code);
            if (!ok) return send(res, 400, { error: 'invalid_code' });
            s.aal = 'aal2';
            return send(res, 200, { ok: true });
          }
          if (url.pathname === '/api/auth/logout') {
            sessions.delete(cookieOf(req) ?? '');
            return send(res, 200, { ok: true }, { 'set-cookie': `${ACCESS}=; Max-Age=0; Path=/; Secure; HttpOnly` });
          }
        }
        send(res, 404, { error: 'not_found' });
      });
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(stubPort, 'localhost', resolve);
      });
      expect((server.address() as AddressInfo).port).toBe(stubPort);
      await use();
      await new Promise((r) => server.close(r));
    },
    { scope: 'worker', auto: true },
  ],
});

test.describe('totp', () => {
  // RFC 6238 appendix B (SHA-1, secret "12345678901234567890"), last 6 digits of the 8-digit codes.
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
  const vectors: Array<[number, string]> = [
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ];
  for (const [t, code] of vectors) {
    test(`RFC 6238 vector at ${t}s is ${code}`, () => {
      expect(totpCode(secret, { atMs: t * 1000 })).toBe(code);
    });
  }
  test('base32 decodes the RFC secret', () => {
    expect(base32Decode(secret).toString('ascii')).toBe('12345678901234567890');
    expect(() => base32Decode('not*base32')).toThrow();
  });
});

test.describe('session fixtures', () => {
  test('ownerPage is signed in as super_admin at aal2, with the project device settings', async ({ ownerPage }) => {
    const me = await whoAmI(ownerPage.context(), 'http://localhost:' + stubPort);
    expect(me.status).toBe(200);
    expect(me.data).toMatchObject({ role: 'super_admin', aal: 'aal2' });
    // the project's phone settings reach contexts made with browser.newContext()
    expect(ownerPage.viewportSize()).toEqual({ width: 390, height: 844 });
    expect(await ownerPage.evaluate(() => navigator.maxTouchPoints)).toBeGreaterThan(0);
  });

  test('the access cookie is HttpOnly and page script cannot read it', async ({ ownerPage }) => {
    await ownerPage.goto('/');
    const cookies = await ownerPage.context().cookies();
    const access = cookies.find((c) => c.name === ACCESS);
    expect(access, 'cookie jar keeps a Secure __Host- cookie on http://localhost').toBeTruthy();
    expect(access).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Lax', path: '/' });
    expect(await ownerPage.evaluate(() => document.cookie)).not.toContain('sb-access');
  });

  test('userPage is a plain user at aal1', async ({ userPage }) => {
    const me = await whoAmI(userPage.context(), 'http://localhost:' + stubPort);
    expect(me.data).toMatchObject({ role: 'user', aal: 'aal1' });
  });

  test('anonPage has no session', async ({ anonPage }) => {
    const me = await whoAmI(anonPage.context(), 'http://localhost:' + stubPort);
    expect(me.status).toBe(401);
  });

  test('login with mfa:false stays at aal1, and logout ends the session', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const me = await login(context, baseURL!, 'owner', { mfa: false });
    expect(me.aal).toBe('aal1');
    const out = await apiAs(context, baseURL!, '/api/auth/logout', { method: 'POST', body: {} });
    expect(out.status).toBe(200);
    expect((await whoAmI(context, baseURL!)).status).toBe(401);
    await context.close();
  });

  test('a POST from another origin is refused by the stub (apiAs can send one on purpose)', async ({ anonPage, baseURL }) => {
    const res = await apiAs(anonPage.context(), baseURL!, '/api/auth/login', {
      method: 'POST',
      body: {},
      origin: 'https://evil.example',
    });
    expect(res.status).toBe(403);
  });

  test('login fails loudly on bad credentials', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const saved = process.env.E2E_USER_PASSWORD;
    // seededUsers() is cached, so call the route directly with a wrong password
    const res = await apiAs(context, baseURL!, '/api/auth/login', { method: 'POST', body: { email: 'user@example.test', password: 'wrong' } });
    expect(res.status).toBe(401);
    process.env.E2E_USER_PASSWORD = saved;
    await context.close();
  });
});

test.describe('axe helper', () => {
  test('a clean page passes', async ({ page }) => {
    await page.goto('/');
    await expectNoAxeViolations(page);
  });

  test('a broken page is reported with rule ids and targets', async ({ page }) => {
    await page.goto('/bad');
    const found = await axeViolations(page);
    expect(found.map((v) => v.id).sort()).toEqual(expect.arrayContaining(['button-name', 'color-contrast']));
    expect(found.find((v) => v.id === 'button-name')?.targets[0]).toContain('button');
    await expect(expectNoAxeViolations(page)).rejects.toThrow(/axe found/);
  });

  test('exclude and a reasoned disable work; a disable without a reason is refused', async ({ page }) => {
    await page.goto('/bad');
    const rest = await axeViolations(page, { exclude: ['button', '.faint'] });
    expect(rest).toEqual([]);
    const noContrast = await axeViolations(page, { disable: [{ rule: 'color-contrast', reason: 'self-test: proves the switch works' }] });
    expect(noContrast.map((v) => v.id)).not.toContain('color-contrast');
    expect(() => axeFor(page, { disable: [{ rule: 'color-contrast', reason: ' ' }] })).toThrow(/without a reason/);
  });
});

test.describe('layout helpers', () => {
  test('sideways scroll is measured', async ({ page }) => {
    await page.goto('/');
    await expectNoHorizontalScroll(page);
    await page.goto('/wide');
    expect(await horizontalOverflow(page)).toBeGreaterThan(400);
    await expect(expectNoHorizontalScroll(page)).rejects.toThrow(/wider than/);
  });

  test('small tap targets are listed; inline text links and big buttons are not', async ({ page }) => {
    await page.goto('/targets');
    const small = await smallTargets(page, 44);
    expect(small.map((s) => s.name)).toEqual(['Small']);
    expect(await smallTargets(page, 24)).toEqual([]);
  });

  test('200% text keeps the stub page free of sideways scroll, and can be undone', async ({ page }) => {
    await page.goto('/');
    const undo = await setTextScale(page, 2);
    expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('34px');
    await expectNoHorizontalScroll(page);
    await undo();
    expect(await page.evaluate(() => getComputedStyle(document.body).fontSize)).toBe('17px');
  });
});

test.describe('console guard', () => {
  test('classifies messages', () => {
    expect(classifyConsole('error', "Refused to apply inline style because it violates the following Content Security Policy directive")?.kind).toBe('csp');
    expect(classifyConsole('error', 'Failed to load resource: the server responded with a status of 401')).toBeNull();
    expect(classifyConsole('error', 'TypeError: x is undefined')?.kind).toBe('console');
    expect(classifyConsole('log', 'hello')).toBeNull();
    expect(classifyConsole('warning', 'deprecated')).toBeNull();
  });

  test('catches a real CSP violation and a page error, and honors the allow list', async ({ browser, baseURL }) => {
    const context = await browser.newContext({ baseURL });
    const watch = watchContext(context);
    const p = await context.newPage();
    await p.goto('/csp');
    await p.evaluate(() => setTimeout(() => { throw new Error('boom'); }, 0));
    await p.waitForTimeout(100);
    expect(watch.problems.map((x) => x.kind).sort()).toEqual(['csp', 'pageerror']);
    await context.close();

    const quiet = await browser.newContext({ baseURL });
    const watch2 = watchContext(quiet, [/Content Security Policy/]);
    const p2 = await quiet.newPage();
    await p2.goto('/csp');
    expect(watch2.problems).toEqual([]);
    await quiet.close();
  });
});
