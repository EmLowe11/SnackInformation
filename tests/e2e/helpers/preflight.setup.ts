// Runs once before every app project. Fails fast, with one clear message, when the app isn't up,
// instead of 200 "connection refused" failures.
import { test as setup, expect } from '@playwright/test';
import { baseURL, portBase } from './env.ts';

setup('the app and its functions are up', async ({ request }) => {
  const hint = `Start it first:  npm run dev -- --port-base ${portBase}   (or run with E2E_START_SERVER=1, or set E2E_BASE_URL)`;
  let page;
  try {
    page = await request.get(baseURL + '/', { timeout: 10_000 });
  } catch (err) {
    throw new Error(`Nothing answers at ${baseURL}. ${hint}\n${String(err)}`);
  }
  expect(page.status(), `GET ${baseURL}/`).toBe(200);

  // An anonymous call to a guarded route must answer 401 JSON: proves the functions are running
  // and the guard is in front of them.
  const me = await request.get(baseURL + '/api/me', { failOnStatusCode: false, maxRedirects: 0 });
  expect(me.status(), `GET ${baseURL}/api/me without a session (are the functions running? ${hint})`).toBe(401);
  expect(me.headers()['x-content-type-options']).toBe('nosniff');
});
