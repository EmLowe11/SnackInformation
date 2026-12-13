# Vitest: getting started

Source: https://vitest.dev/guide/ (fetched 2026-12)

- Needs Vite 6.4 or newer and Node 22.12 or newer.
- Install as a dev dependency: `npm install -D vitest`.
- Test files have `.test.` or `.spec.` in the name, for example
  `money.test.ts`.
- `import { describe, it, expect } from 'vitest'`.
- `vitest` runs in watch mode during development; **`vitest run`** runs once
  (use this in CI and before release).
- Vitest reads `vite.config.*` if present, or its own `vitest.config.*`.

## What we unit-test with Vitest

Money math (`money-math-florida-tax` skill), deal and proposal validation,
path allow-list, key builders for Blobs, and function handlers with recorded
Claude responses (never live calls in unit tests).
