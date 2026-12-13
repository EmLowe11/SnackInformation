# 11. Local run proof

```
Local run proof (2026-12-13T22:14:20Z)
npm run dev -- --port-base 9500 (mocks: Supabase 9501, Claude 9502, GitHub 9503)
dev: supabase-mock on http://127.0.0.1:9501
dev: anthropic-mock on http://127.0.0.1:9502
dev: github-mock on http://127.0.0.1:9503
dev: urls in /home/user/SnackInformation/node_modules/.cache/sdf-dev/9500/urls.json
dev: app at http://localhost:9500
seed-dev: sample data already there

Unit tests: 366 passed, 2 skipped (vitest)
Browser tests: 113 passed on iphone-390, phone-320, pixel-7, phone-dark, desktop (playwright, chromium)
Build: ok; secret scan: clean; tsc: no errors; team validator: 16 agents, 29 skills, 0 problems
```

Phone screenshots (390 × 844): `docs/screens/`.
