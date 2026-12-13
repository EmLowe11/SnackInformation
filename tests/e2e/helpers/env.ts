// Where the e2e tests find the app and its mocks.
//
// ASSUMPTION (Quinn, Wave 1): `node scripts/dev.mjs --port-base N` serves the app at
// http://localhost:N. The mocks keep their default ports (54321 / 54322 / 54323) unless the
// E2E_*_MOCK_URL variables say otherwise. Remy confirms or corrects this in his W1 report.
//
// Quinn's own port base is 9500 (builders use 9100 Leo, 9200 Nora, 9300 Otto, 9400 Kai).

const num = (value: string | undefined, fallback: number): number => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 && n < 65_000 ? n : fallback;
};

export const portBase = num(process.env.E2E_PORT_BASE, 9500);

/** The app under test. Override with E2E_BASE_URL to point at a deploy preview. */
export const baseURL = process.env.E2E_BASE_URL ?? `http://localhost:${portBase}`;

/** The harness self-test starts a tiny stub server here (see helpers/harness.selftest.spec.ts). */
export const stubPort = portBase + 99;
export const stubURL = `http://localhost:${stubPort}`;

export const mockUrls = {
  supabase: process.env.E2E_SUPABASE_MOCK_URL ?? 'http://localhost:54321',
  anthropic: process.env.E2E_ANTHROPIC_MOCK_URL ?? 'http://localhost:54322',
  github: process.env.E2E_GITHUB_MOCK_URL ?? 'http://localhost:54323',
} as const;

/** True when Playwright should start `npm run dev` itself (otherwise start it by hand). */
export const startServer = process.env.E2E_START_SERVER === '1';
