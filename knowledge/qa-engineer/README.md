# Knowledge: qa-engineer

Read every file here before you answer. Prefer it over memory.

- `docs/playwright-emulation.md`: devices, viewport, locale, permissions, color scheme, offline; our test matrix
- `docs/playwright-accessibility-testing.md`: axe with WCAG tags, include/exclude, fingerprints, fixtures
- `docs/vitest.md`: requirements, file names, `vitest run`, what we unit-test
- `examples/format-money.test.mjs`: a **Vitest syntax demo only**. It tests helpers defined inside the file, not the app's money code (that is `knowledge/pricing-margin-analyst/examples/money.mjs`). Copy it to a folder outside the repo that has vitest installed and run `npx vitest run format-money.test.mjs` (vitest leaves `node_modules/.vite` in whatever folder it runs from)
- `examples/mobile-a11y-check.mjs`: emulated iPhone + axe + 44×44 target check (needs `playwright` and `@axe-core/playwright`)
- See also `knowledge/pwa-mobile-expert/examples/offline-test.mjs` for an offline test.
