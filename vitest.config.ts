import { defineConfig } from "vitest/config";

// Unit and API tests run in Node. Playwright owns tests/e2e (npm run test:e2e).
export default defineConfig({
  test: {
    environment: "node",
    include: [
      "tests/unit/**/*.test.{ts,mts,mjs}",
      "tests/api/**/*.test.{ts,mts,mjs}",
    ],
    exclude: ["tests/e2e/**", "node_modules/**", "dist/**", ".netlify/**"],
    testTimeout: 20_000,
    hookTimeout: 30_000,
    restoreMocks: true,
    unstubEnvs: true,
    unstubGlobals: true,
  },
});
