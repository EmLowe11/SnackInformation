# 07 — Testing and accessibility

## Test layers

| Layer | Tool (suggested) | What to cover |
|---|---|---|
| Unit | Vitest (or Node's built-in `node:test`) | Money math (doc 03), divisor lookup, shipping allocation, path allow-list/normalizer, proposal validator, schema validation of agent output, budget ledger, model-alias mapping, agent frontmatter parser |
| Function / API | Vitest calling the exported handlers with `new Request(...)`; `netlify dev` for local runs | Supabase token and role guard on every `/api/*` (auth test plan below); rate-limit config present; budget refusal; job lifecycle (queued → done/failed); Blobs writes (local sandboxed store) |
| Claude integration | Recorded fixtures (saved real responses) + a small live smoke test run manually | `pause_turn` resume and cap; `refusal`/`max_tokens` handling; web search error object (`content` is an object, not a list); URL check drops invented links; `submit_deals` / `propose_change` input validation |
| GitHub integration | Mock `fetch` for unit tests; a throwaway test repo + its own fine-grained token for an end-to-end check | Atomic commit (tree → commit → ref); stale base SHA → `stale`; double approve → one commit; denied paths never reach GitHub |
| End-to-end | Playwright (Chromium is preinstalled in the cloud dev container) against `netlify dev` or a Deploy Preview | Add product → add price → see cost/unit and profit; deal search job polling; Agent Console chat; propose → diff → approve (with GitHub mocked); offline banner |
| PWA | Lighthouse / Chrome DevTools Application panel, and real phones | Manifest valid (192 + 512 icons, `start_url`, `display`), service worker registers, install on Android Chrome and iOS Safari (Share → Add to Home Screen), push permission only after tap, push received when installed |
| Security | Unit tests + manual checklist | Path policy and content checks (attack cases in the auth test plan below), CSRF (wrong Origin rejected), no secret in any built asset or function source (CI secret scan below), CSP and the other headers present |

## This build's test matrix (Wave 1 harness, Quinn, 2026-12-13)

Everything runs locally with mocks (Supabase, Anthropic, GitHub): no live call, no spend.

| Layer | Command | Where | Status after Wave 1 |
|---|---|---|---|
| Unit and API | `npm test` (`vitest run`) | `tests/unit`, `tests/api` | route-coverage and no-data-import are in; both go green when the Wave 1 functions exist |
| Harness self-test | `npx playwright test --project=harness` | `tests/e2e/helpers/harness.selftest.spec.ts` | 22 of 22 pass, no app needed |
| End to end | `npm run dev -- --port-base 9500`, then `npm run test:e2e` | `tests/e2e/*.spec.ts` | specs are written in Wave 2 |
| Typecheck | `npm run typecheck` | all `.ts` | includes the harness |
| Real devices | by hand, checklist below | iPhone, Android | before each release |

**Playwright projects** (Chromium only; the cloud container has no WebKit). `playwright.config.ts`:

| Project | Size and settings | Runs |
|---|---|---|
| `iphone-390` | 390×844, iPhone UA, touch, mobile | every spec (the main phone) |
| `phone-320` | 320×568 (smallest width, doc 07 "Motion and zoom") | tests tagged `@layout` |
| `pixel-7` | Pixel 7 preset (412×839) | tests tagged `@layout` |
| `phone-dark` | 390×844, `colorScheme: dark`, `reducedMotion: reduce` | tests tagged `@layout` |
| `desktop` | 1280×800 | every spec |
| `preflight` | none | runs first; fails with one clear message if the app or `/api/me` (401) doesn't answer |
| `harness` | stub server on port base + 99 | the helpers' own self-test |

Tag a test `@layout` (in its title or `{ tag: '@layout' }`) when it must hold at every size: no sideways
scroll, tap targets, axe, 200% text. Flows and API checks stay untagged. Settings: trace off (use `--trace on` only to
debug), screenshots on failure, 1 worker (one server, one set of stores; raise `E2E_WORKERS` only
with unique data per test), `outputDir` is `test-results/pw` so the builders' `test-results/screens/` is never wiped.

**Environment:** `E2E_PORT_BASE` (default 9500; Leo 9100, Nora 9200, Otto 9300, Kai 9400), `E2E_BASE_URL`
(a deploy preview), `E2E_START_SERVER=1` (Playwright starts `node scripts/dev.mjs --port-base N`),
`E2E_{SUPABASE,ANTHROPIC,GITHUB}_MOCK_URL`, `E2E_OWNER_*` / `E2E_USER_*` (email, password, TOTP secret),
`EXPECT_ALL_ROUTES=1` (route-coverage then also requires the Wave 2 functions; set it for the Wave 3 run).

**Helpers** (`tests/e2e/helpers/`). Specs import `{ test, expect }` from `./helpers/fixtures.ts`.
- `fixtures.ts`: `ownerPage` (super_admin, authenticator step done, `aal2`), `userPage` (role `user`),
  `anonPage`, and `page`. The login runs once per worker. Every page fails its test on a page error, a
  CSP violation or a `console.error` (allow one with `test.use({ allowedConsole: [/regex/] })`).
- `auth.ts`: `login`, `logout`, `whoAmI`, and `apiAs(context, baseURL, path, { method, body, origin })`
  for API checks with the context's cookies and a same-site `Origin` (pass `origin: null` to send none).
- `axe.ts`: `expectNoAxeViolations(page, { include, exclude, disable })`: WCAG 2.0, 2.1 and 2.2 A and AA tags. A
  `disable` entry must carry a written reason.
- `layout.ts`: `expectNoHorizontalScroll`, `expectTapTargets(page, 44)` (24 is the WCAG floor), `smallTargets`,
  `setTextScale(page, 2)` (root font size to 200%; only rem-based CSS follows it, so the app's CSS must use `rem`).
- `totp.ts` (RFC 6238, verified with the RFC vectors), `users.ts`, `env.ts`.

**Traps found while building the harness** (each has a self-test):
1. With `isMobile`, Chromium grows `window.innerWidth` to the width of wide content (916 on a 390 px phone), so
   a check against `innerWidth` passes every page that scrolls sideways. `horizontalOverflow` compares with the
   viewport size instead.
2. `devices['iPhone 13']` and `devices['iPhone SE']` say `defaultBrowserType: 'webkit'`, and iPhone 13's viewport is
   390×664, not 390×844. The config forces Chromium and the sizes.
3. Playwright empties its `outputDir` on every run. The default `test-results/` would delete the screenshots in `test-results/screens/`.
4. Secure and `__Host-` cookies work on `http://localhost` in Chromium and in the Playwright cookie jar, so the login
   helper and saved sessions work without HTTPS. Page script can't read the HttpOnly cookie (checked).

**Structure tests in `npm test`:**
- `tests/unit/route-coverage.test.ts`: every file in `netlify/functions/` is `.mts`, its default export is
  `guarded(...)` or `publicRoute(...)` imported from `./_lib/auth`, and the exported function carries the tag. `publicRoute`
  is allowed only in `auth-*.mts` and needs `config.rateLimit`. A business route may not ask for `need: 'user'`; `source: 'bearer'`
  is allowed only in `deal-search-run` and `alert-send`; `stepUp` only in `proposal-approve`; paths sit under `/api/`, with
  no catch-all and no two functions on one path; all Wave 1 files and contract paths exist. A stray `.js` or folder in
  `netlify/functions/` fails, because Netlify would deploy it as an unguarded function. To open another public
  route, record the reason in the ADR and add the file to `PUBLIC_FILES` in the test.
- `tests/unit/no-data-import.test.ts`: nothing under `netlify/` imports or reads `data/`, and no `data/*.json` holds a sample
  flag, a price or a check date (sample data stays in `tests/fixtures` and local stores).

**Real-device checklist (before each release, owner present when possible).** Record the date, device, OS and result.
- iPhone (Safari 16.4+): Share → Add to Home Screen, opens standalone; airplane mode shows the last saved deals and the
  offline banner; "Turn on price alerts" asks only after the tap; a test push arrives on the installed app; log out, go offline, no cached business data.
- Android (Chrome): install prompt or menu install; offline as above; push; the back button leaves modals and sheets cleanly.
- VoiceOver (iPhone) and TalkBack (Android): find a deal (cost per unit and profit are read as words), add a price, set an alert,
  open the Console, read a diff (`+`/`−` announced as added/removed), Approve with the code.
- Text size at the largest Dynamic Type / font scale, and 320 px width: nothing is cut off.

### Auth test plan (Supabase Auth, ADR 0003)

Owner: qa-engineer (Quinn), with Nora. No test calls a live Supabase project
except the manual pre-launch checks at the end. Updated 2026-12-13 from
Quinn's QA review and Vera's security review.

**Database (PGlite, `knowledge/supabase-auth-engineer/examples/profiles-rls.test.mjs`)**
- New auth user → one profile, role `user`, even with `role` in sign-up metadata.
- A user reads only their own row; a token without `sub` reads nothing; `anon` has no grant.
- A user can't update `role` (column privilege), can't insert or delete any profile, can't edit another user's row.
- Even with a mistaken `grant update (role)`, the guard trigger blocks a role change.
- Only `user` and `super_admin` pass the check constraint; the owner (role `postgres`) grants `super_admin` **by ID**, and the update changes exactly 1 row.
- `display_name`: control and bidi-override characters and over-long names are refused by the check constraint.
- No `security definer` function in `public`; deleting the auth user deletes the profile.

**Function guard (`examples/function-guard.mjs`, then the same cases against every real handler)**
- 401: no token, garbage, expired (past the 30 s tolerance), wrong issuer, wrong audience, another signing key, `alg: none`, HS256, non-UUID `sub`, an anonymous user (`is_anonymous: true`).
- 401: a valid token sent only as `Authorization: Bearer` to a **sync** function (Bearer is accepted only by background functions).
- 403: `user` on every `super_admin` route (agents, chat, approve, deal search, business data); no profile row.
- 403 `step_up_required`: `super_admin` at `aal1` on every `super_admin` route (Q24 working default).
- 503: Supabase unreachable for the role read; JWKS can't be fetched (network error, 5xx, timeout). Never 200, never 401.
- Approve: `aal1` → 403; `aal2` with TOTP older than 5 minutes → 403; fresh TOTP but `getUser()` fails (session signed out) → 401; fresh TOTP and live user → 200; `user` with MFA → 403.
- Config: the function refuses to start on a non-publishable key; on an env var **name** matching `/(SUPABASE|SB)_.*(SECRET|SERVICE|ADMIN)/i` (for example `SB_ADMIN_KEY`); on any **value** starting with `sb_secret_` or holding a JWT with `role: "service_role"`, whatever the variable is called.
- A test lists every `/api/*` route and fails if one has no guard (except the public `/api/auth/*` entry routes).

**Auth routes (mocked Supabase `fetch`)**
- Sign-up and forgot-password give the same answer for known and unknown emails, and take at least the padded time in both cases.
- Login error never says which field was wrong; an **unconfirmed email** gets the same generic error.
- Rate limits: login 6th try in 60 s → 429; sign-up 6th in 60 s → 429; forgot 4th in 60 s → 429; Google start 11th in 60 s → 429; MFA verify 6th in 60 s → 429.
- Cookies: `__Host-sb-access` HttpOnly, Secure, SameSite=Lax, Path=/; refresh cookie Path=/api/auth; nothing token-like in the response body or in `localStorage`.
- Google: start sets the PKCE verifier cookie and redirects to `/auth/v1/authorize?provider=google`; callback without the verifier cookie fails; the verifier cookie is cleared after use.
- `/api/auth/confirm` GET: only shows the Continue page and **doesn't** call `verifyOtp`; a `type` other than `email` or `recovery` → 400; a malformed `token_hash` → 400.
- `/api/auth/confirm` POST: expired, already-used or invalid hash → one generic error and no cookies; a `next` that isn't on the fixed list → refused (no open redirect); POST without a same-site `Origin` → 403.
- `/api/auth/reset`: works only when the newest `amr` entry is the email-link method and under 10 minutes old; a password sign-in (newest `amr` = `password`) → 403; a link older than 10 minutes → 403; a second reset with the same recovery session after the first succeeded → 403; an account with a verified factor at `aal1` → 403 `step_up_required`.
- `/api/auth/refresh`: an expired, revoked or reused refresh token → 401 **and** both cookies cleared (`Max-Age=0`).
- `/api/auth/mfa/enroll`: first factor → QR and secret returned once; account that already has a verified factor → 409 and nothing created. `/api/auth/mfa/verify`: wrong code → generic error, no `aal2`; rate limit as above; a user blocked or deleted in Supabase → 401.
- `/api/me`: returns only the caller's own `id`, `role` and `aal`; a query or body naming another user ID is ignored.
- Role-change attempts: a `role` field in any request body is ignored; sign-up with `role: "super_admin"` in metadata → profile role `user`; `/api/me` after either still says `user`.
- POST without a same-site `Origin` → 403 on every state-changing route.
- Logout clears both cookies and revokes the refresh token (`scope: local`); "everywhere" uses `global`.
- Every `/api/auth/*` and `/api/me` response has `Cache-Control: no-store`; every function response has `X-Content-Type-Options: nosniff`.

**Attack cases from the security review (Vera)**
- *Owner pre-registration (SQL, PGlite):* an attacker-created account with the owner's email exists; the setup procedure (delete that user, create the owner's in the dashboard, promote by ID) leaves exactly one `super_admin`, the owner's ID; promoting a user ID that doesn't exist changes 0 rows.
- *Guard:* a token from a revoked legacy HS256 secret → 401; a `service_role`-looking JWT sent as the user token → 401 (not ES256, wrong audience); a `user` token with `aal2` on Approve → 403.
- *Path policy* (`knowledge/security-expert/examples/path-allowlist.mjs`): refused: `CLAUDE.MD`, `src/CLAUDE.md`, `src/CLAUDE.local.md`, `src/.claude/agents/x.md`, `public/.mcp.json`, `src/.netlify/x`, `Netlify.toml`, `NETLIFY/functions/x.mts`, `Docs/ADR/0003-supabase-auth.md`, `docs/adr/0004-new.md`, `docs/05-architecture.md`, `docs/06-agent-console-and-security.md`, `docs/expert-roster.md`, `docs/agent-brains.md`, `src/console/approve.js`, `src/agents.html`, `src/a./b.js`, `src/.hidden.js`, `src/x .js` (space), `src/%2e%2e/x`, a Cyrillic look-alike in `src/`, `src/App.js` when `src/app.js` exists at `base_sha`. Allowed: `src/js/list.js`, `docs/notes.md`, `data/stores.json`.
- *Content checks:* a file containing `navigator.serviceWorker.register`, `importScripts(` or a `Service-Worker-Allowed` header is refused, in any case mix; so are the secret patterns.
- *Background:* the fan-out URL comes from `APP_ORIGIN` even when the request has a forged `Host` or `X-Forwarded-Host`; `GET /api/deal-jobs/:id` never starts a task; two `POST .../continue` calls start each queued task once.

**End to end (Playwright, phone size, mocked Supabase)**
- An unsigned visitor opening any app page lands on Log in.
- Sign up → check email → confirm link → Continue → `user` sees No access; `super_admin` sees the app.
- Log in, log out, forgot → set new password; Google happy path and cancel.
- MFA: `super_admin` enrolls the authenticator app (QR shown, code verified); a new session asks for the code before any `super_admin` screen; Approve asks for a fresh code when the last one is over 5 minutes old.
- The Agents tab is hidden for `user` (cosmetic only); typing the URL or calling the API still gets 403, **which is the real control**.
- Access token expires mid-use → the page refreshes silently and the action succeeds; a failed refresh lands on Log in without losing typed form data.
- Service worker: after logout, going offline and reopening the app shows **no** cached business data or API responses.
- axe on every auth screen; VoiceOver reads errors.

**Manual pre-launch checks on the real projects (owner present)**
- The owner signs in to the app **with their own password** after promotion, and the account screen shows the user ID that was promoted.
- Only one account exists for the owner's email; TOTP enrollment is off in the dashboard after the owner enrolled.
- Legacy `anon` and `service_role` keys are disabled, no secret key exists, and the legacy JWT secret is revoked (at least 1 hour 15 minutes after the ES256 rotation).
- Anonymous sign-ins off; Confirm email and Confirm phone on; custom SMTP sends a test email.
- Access token `aud` is `authenticated` and `alg` is `ES256` (decode one real token).
- After logout, `getUser()` fails for the old access token (Approve's live check).
- After TOTP verify, the new token has `aal2` and a fresh `totp` in `amr`.
- A recovery link's newest `amr` method is recorded (`otp` or `recovery`) and matches the reset rule.
- Production redirect allow list has exact URLs only; a preview URL is refused by production.
- Response headers on the live site: CSP, `nosniff`, `Cross-Origin-Opener-Policy: same-origin`, and `Strict-Transport-Security` on the custom domain.

### Must-have unit test cases (money)

- Worked example from doc 03 → cost/unit $0.3796, profit $1.1531.
- Sale price missing → uses regular price; percent off not shown.
- Shipping split across three lines sums exactly to the order shipping (no lost cent).
- `units_per_pack` 0 or missing → no computation, record flagged.
- Membership fee is never in cost per unit (D9); shipping and pickup are shared by units (D8).
- Break-even and 40%-target price; every warning (D11) fires on its own.
- Rounding: values at x.xx5 round consistently (choose banker's or half-up and test it).

### Testing the agent without spending money

- Keep fixtures of real API responses (with secrets stripped) and replay
  them through the parser.
- Run live tests only on demand with a tiny `max_uses` and `max_tokens`,
  and against the dedicated Console workspace with its own spend limit.
- Track a small eval set: 10 known products with known current deals; score
  "found correct store", "link opens the right product", "pack count right".

## Accessibility (target WCAG 2.2 AA)

The owner will use this on a phone in stores and parking lots, often
one-handed and in sunlight.

- **Contrast**: text ≥ 4.5:1 (large text ≥ 3:1); non-text UI (borders of
  inputs, focus rings, icons that convey meaning) ≥ 3:1. Don't show "price
  went down" with color alone: add an arrow and text ("▼ 12% lower").
- **Target size**: tap targets at least 24×24 CSS px (WCAG 2.2 AA minimum);
  aim for ~44×44 for primary buttons (Approve, Add price).
- **Semantic HTML first**: real `<button>`, `<a href>`, `<label for>`,
  `<table>` with `<th scope>` for price comparisons, headings in order,
  landmarks (`<header> <nav> <main>`).
- **Forms**: visible labels, `inputmode="decimal"` for prices,
  `inputmode="numeric"` for pack counts, errors announced and linked with
  `aria-describedby`, no data lost on error.
- **Dynamic content**: deal-search progress and new chat messages in a polite
  live region (`aria-live="polite"`); don't move focus unexpectedly; when a
  job finishes, announce "5 deals found".
- **Focus**: visible focus style; logical order; focus returns to the trigger
  after closing a dialog; the Approve dialog traps focus while open and
  Escape cancels.
- **Diff view**: not color-only — prefix lines with `+`/`−` and label
  "added"/"removed" for screen readers.
- **Motion and zoom**: respect `prefers-reduced-motion`; allow pinch zoom
  (no `maximum-scale=1`/`user-scalable=no`); layout works at 200% text size
  and 320 px width.
- **Links out**: product links say where they go ("View at Sam's Club") and
  indicate they open the store site.
- **Language**: `<html lang="en">`.

### Accessibility tooling

- Automated: axe-core via `@axe-core/playwright` in the e2e suite (fails the
  build on serious/critical issues); Lighthouse accessibility score as a
  smoke signal.
- Manual each release: keyboard-only pass; VoiceOver on iPhone (installed
  PWA) and TalkBack on Android for the main flows (find deal, add price,
  approve change).

## CI suggestion (GitHub Actions, later)

`npm ci` → lint → typecheck → unit tests → build → secret scan → Playwright
e2e with axe against `netlify dev`. Agents must not be able to modify CI files
(see the deny list in doc 06).

**Secret scan** (one CI step; any match fails the build):

```sh
# Browser bundle: not even the words may appear.
if grep -rEn 'sk-ant-|github_pat_|ghp_|sb_secret_|service_role|eyJ[A-Za-z0-9_-]{20,}\.' dist/; then
  echo "secret-like text in dist/"; exit 1
fi
# Function and app source: key-shaped values only. The guard's own check
# mentions the prefix `sb_secret_` and the word `service_role`, so plain
# words would match it; real keys have key characters after the prefix.
if grep -rEn 'sk-ant-[A-Za-z0-9_-]{10,}|github_pat_[A-Za-z0-9_]{10,}|ghp_[A-Za-z0-9]{20,}|sb_secret_[A-Za-z0-9_-]{10,}|eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.' netlify/ src/ supabase/ data/; then
  echo "key-shaped value in source"; exit 1
fi
```

(Explicit `if` checks, not `! grep`: Bash's `set -e` ignores a negated
command, so a `! grep` line that isn't last would never fail the step.)

This replaces the earlier manual `grep` for `sb_secret_` and `service_role`.

## Sources

- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- WCAG 2.2 target size (minimum) 2.5.8: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- Playwright accessibility testing: https://playwright.dev/docs/accessibility-testing
- axe-core: https://github.com/dequelabs/axe-core
- Netlify CLI functions invoke / local dev: https://docs.netlify.com/build/functions/scheduled-functions/ (developing and debugging section)
- MDN PWA installability (for PWA checks): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
