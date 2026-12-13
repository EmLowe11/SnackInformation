---
name: testing
description: "Testing Snack Deal Finder: Vitest unit tests for money math and validation, function tests with recorded Claude responses, Playwright end-to-end tests, axe accessibility checks and real-device checks. Use when writing tests or checking a change before release."
user-invocable: false
---

# Testing

- **Unit (Vitest):** money math (percent off, allocation, cost per unit, divisor, profit, rounding edges such as half a cent, zero and missing units), schema validation, the path allow-list (traversal, encoding, deny-wins), and the budget estimate.
- **Fixture to keep:** vend $1.75, divisor 1.0686, 6% card fee, cost per unit $0.3796 → profit $1.1531, margin 70.4%.
- **Functions:** call handlers with a `Request`; in-memory Blobs; **recorded Claude responses** (no live API calls in CI), including `pause_turn`, `refusal`, `max_tokens`, and web-search errors returned as HTTP 200. GitHub calls mocked: stale `base_sha`, 409 and 422.
- **Security tests:** every `/api/*` route rejects a missing, expired, wrong-issuer, wrong-audience, `alg: none` or foreign-key token (401) and a `user` token where `super_admin` is needed (403); RLS tests in PGlite for every table; CSRF origin check; approve without MFA step-up fails; a proposal touching a denied path fails. Auth test plan: `docs/07-testing-and-accessibility.md`.
- **End to end (Playwright):** sign up, confirm (mocked email), log in, Google sign-in (mocked Supabase), forgot password, "no access" for a `user`, add a product, enter a price, see cost and profit, set an alert, run a mocked deal search, Console chat, propose, Approve (mocked commit). Run at a phone size. Use `--trace off` unless debugging.
- **Accessibility:** axe on every page; manual VoiceOver and TalkBack before release.
- **PWA:** manifest and service worker checks, offline mode, install on a real iPhone and Android phone, and a push test on an installed iPhone.
- **Release gate:** all tests green on the deploy preview, then QA sign-off.

Details: `docs/07-testing-and-accessibility.md`.
