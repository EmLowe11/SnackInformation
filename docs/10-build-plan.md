# 10 — Build plan: Snack Deal Finder v1 (deploy-ready for Netlify)

Owner: orchestrator (Grace). Written 2026-12-13 from `main` = `3a1e1f2`.
The main session launches each expert as planned here (one turn per wave
step, every expert in that step in parallel) and routes the
`→ agent: request` lines back to Grace.

Owner request: deal screens, favorites, history, alerts, best trip, PWA
with offline; the Agent Console (agent list, chat, propose, diff, Approve,
GitHub commit) behind Supabase login with only `super_admin`; How it works
and Resources pages; `netlify.toml`; a local run as proof; README; push to `main`.

## 0. Working defaults for this build (ASSUMPTION, owner can overrule)

- Q20–Q26 use the recommended answers in `docs/08-owner-decisions.md`:
  HttpOnly cookie sessions, `super_admin` only for all business data and paid
  calls, `aal2` on every `super_admin` route, TOTP under 5 minutes for Approve,
  previews get their own empty stores, and branches that change functions or
  the build get no preview before review.
- **The paid deal search (ADR 0002) is in scope.** Owner-entered prices and
  confirmed leads are the only real prices. All other data is **sample data**
  (`sample: true`, shown as "Sample") and is loaded only into local or dev stores.
- **The restock list is your favorites with a quantity** (`restockQty` on the
  `watch` record), so there is no new store. The best-trip view uses it.
- **One machine price per product** (`products.vendPriceCents`). Profit uses the
  default machine's county and fees from `settings`. Defaults: Sam's Club is the
  only membership held (D1); two machines, Seminole and Orange (D2); card fee 6%
  (D3). The divisor stays unconfirmed until the owner checks it against Florida DOR form DR-15DSS.
- **How it works** and **Resources** are public pages: they hold no business data.
- **Agent chat prompt** = the agent's body + its preloaded skills + the text
  files in its knowledge folder (`.md`/`.mjs`/`.sql`/`.json`, no PDF/PNG), with a
  cap of about 120 KB per agent. Prompt caching is on for the system block.
- The password hint says **12 characters** (ADR 0003 §9). The text in docs/09 says
  8, so Jade fixes it.
- **No live Supabase, Claude, GitHub or Open Food Facts calls.** Every one is
  mocked locally. A base-URL override is honored **only** when
  `context.deploy.context === 'dev'` (or in a test-built context) **and** the
  host is a loopback address. Production code paths are unchanged.

## 1. Shared contract (every brief points here)

**Stack:** static vanilla HTML/CSS/ES-module front end in `src/`; `scripts/build.mjs`
copies `src/` + `data/` to `dist/` (publish dir), stamps the SW version and
precache list, runs `scripts/build-agents.mjs`. Functions: TypeScript `.mts`,
v2 handler, `netlify/functions/`. Tests: Vitest (`tests/unit`, `tests/api`),
Playwright 1.63.0 Chromium (`tests/e2e`; browsers at `/opt/pw-browsers`).

**npm scripts** (Iris writes, owners fill): `build` → `node scripts/build.mjs`;
`dev` → `node scripts/dev.mjs` (mocks + `netlify dev`, `--port-base N`
supported, isolated state dir per port base); `test` → `vitest run`;
`test:e2e` → `playwright test`; `scan` → `node scripts/secret-scan.mjs`;
`agents` → `node scripts/build-agents.mjs`; `seed:dev` → `node scripts/seed-dev.mjs`.
**Only Iris (Wave 1) and Remy (later) run `npm install`.** Others ask by handoff.

**Mocks** (each `export async function start({ port }) → { url, close }`):
`tests/mocks/supabase-mock.mjs` :54321 (ES256 JWKS, `/auth/v1/*` incl. TOTP
and a simulated Google authorize, `/rest/v1/profiles`; seeded test users
`owner@example.test` = `super_admin` with known TOTP secret, `user@example.test` = `user`),
`anthropic-mock.mjs` :54322 (fixture replies from `tests/fixtures/anthropic/*.json`,
streaming, `pause_turn`, `web_search`, `submit_deals`, `propose_change`),
`github-mock.mjs` :54323 (refs, trees, commits, contents at `base_sha` from the
local checkout; records calls). Ports shift with `--port-base`.

**`_lib` modules and owners** (`netlify/functions/_lib/`):

| Module | Owner | Exports (minimum) |
|---|---|---|
| `http.ts` | Nora | `json`, `problem(status, code)` (both send `nosniff`; auth and `me` send `no-store`), `dataHeaders()` (N28: `private, no-cache` + `Netlify-CDN-Cache-Control: no-store`), `checkOrigin`, `readJson(req, maxBytes)`, cookie helpers |
| `env.ts` | Nora | `readAuthEnv` (refuses secret names/values, N25: trim, scan whole value, decode every JWT-shaped substring) |
| `auth.ts` | Nora | `guard(req, context, { need, stepUp, reset, source })` → `{ user }` or `Response`; `guarded(opts, handler)` and `publicRoute(handler)` wrappers that tag the export (route-coverage test reads the tag); Approve mode reads `totp` from the body and verifies it for that request (N29) |
| `supabase.ts` | Nora | per-request supabase-js client with cookie `storage` |
| `blobs.ts` | Remy | `openStore(name, context, { consistency })`, the only `@netlify/blobs` import (S31). Stores: `products prices watch alerts push deal-jobs proposals settings usage conversations` |
| `upstream.ts` | Remy | `upstreamBase(service, context)` applies the dev-only loopback override rule above |
| `money.ts` | Morgan | everything in `knowledge/pricing-margin-analyst/examples/money.mjs`, plus `dealView(deal, product, machine, settings, now)` → computed fields, `rankDeals(views)` (cost per unit ascending, unknown shipping last), `bestTrip(restock, latestByProduct, settings)` |
| `claude.ts`, `budget.ts`, `github.ts`, `path-policy.ts`, `agents.ts` | Otto | model alias map and price table; `reserve`/`settle`/`spendSummary` (micro-USD integers, `onlyIfMatch`); atomic Git Data commit; S22 policy; generated registry loader |
| `settings.ts`, `catalog.ts`, `alerts.ts` | Leo | defaults (labeled ASSUMPTION), `onlyIfMatch` writes, price-drop detection |
| `validate.ts`, `stores.ts`, `off.ts`, `deal-prompt.ts` | Miles (Iris stubs them in W1) | deal validation (port of `validate-deals.mjs`), store→domain list, OFF lookup, deal-finder system prompt |
| `push.ts` | Kai (Iris stubs in W1) | `queueAlertSend({ alertId, token }, context)`, `sendToAll` |
| `types.ts` | Iris | Deal record (one deal format, A15, plus `sample`), Product, Settings, Machine, Watch, Alert, Proposal, Job, error codes |

**Routes** (all guarded `super_admin`+`aal2` unless noted): Nora:
`/api/auth/*` (public or signed-in per ADR 0003 §4), `/api/me` (signed in).
Leo: `GET/POST /api/products[?q=]`, `GET/PUT /api/products/:id`,
`GET /api/deals[?productId=]` (computed views, sorted), `POST /api/prices`,
`POST /api/prices/:id/confirm`, `GET /api/history/:productId`,
`GET/PUT /api/settings`, `GET/PUT/DELETE /api/favorites[/:productId]`,
`GET /api/alerts`, `POST /api/trip`. Miles: `POST /api/deal-search`,
`GET /api/deal-jobs/:id`, `POST /api/deal-jobs/:id/continue`,
`/api/deal-search-run` (background), `GET /api/lookup/:upc`. Kai:
`POST /api/push/subscribe`, `GET /api/push/key`, `/api/alert-send` (background).
Otto: `GET /api/agents`, `POST /api/agents/:name/chat` (stream),
`GET /api/proposals[/:id]` (with diff), `POST /api/proposals/:id/approve`,
`POST /api/proposals/:id/reject`, `GET /api/usage`.

**Front-end client contract (Leo owns `src/js/api.js`):** `api(path, { method, body })`
→ `{ ok, status, data }`. On 401 it POSTs `/api/auth/refresh` once and retries,
then goes to `/login.html?next=`. On 403 `step_up_required` it goes to
`/login.html#mfa?next=`. CSP rules: no inline script or style
(`el.style` is fine, `style=""` is not); render text with `textContent` only.

## 2. Waves

Every wave has the same shape: **build (parallel) → peer review (parallel) →
fix (parallel, owners only) → gate.** Within a step, the file ownership listed
here does not overlap.

### Wave 1: Foundations + design (11 experts in parallel)

| Expert | Task | Owns (writes only these) | Output |
|---|---|---|---|
| **Iris** software-architect | Scaffold and record the contract in §1. Pin and install deps: `@netlify/functions @netlify/blobs @supabase/supabase-js jose @anthropic-ai/sdk web-push diff` / dev `typescript vitest @types/node @playwright/test@1.63.0 @axe-core/playwright netlify-cli @electric-sql/pglite`. Write ADR 0004 (static vanilla front end and build to `dist/`; dev-only loopback overrides; agent knowledge bundling; `conversations` store). Amend ADR 0001 and docs 05/06 for the new routes and stores. Write stub `_lib` files for Miles and Kai | `package.json`, lockfile, `tsconfig.json`, `vitest.config.ts`, `.gitignore` (+`_generated/`, `test-results/`, `playwright-report/`), `_lib/types.ts`, stubs `_lib/{validate,stores,off,deal-prompt,push}.ts`, `docs/adr/0004-*.md`, `docs/adr/0001-*.md`, `docs/adr/README.md`, `docs/05-*.md`, `docs/06-*.md` | installed `node_modules`, ADR 0004, contract recorded |
| **Wren** ux-designer | Information architecture and flows for every screen: header (How it works, Resources, Agents for `super_admin`) and footer, tab bar (Deals, Favorites, Trip, Settings), product search and pick, the deals list with every field the owner listed in a fixed order, the Buy button ("Open store page", new tab), lead and sample badges, history, alerts and the alert opt-in, best trip, settings, auth screens and the MFA prompt, Console (list, chat, diff, Approve dialog), offline, empty and error states. One-handed, 44 px targets, 320 px width | `docs/design/flows.md` | flows + wireframes as text, length limits per string |
| **Sable** ui-designer | Liquid Glass tokens and components in dark brown and tan plus a neutral (D6), contrast ≥ 4.5:1 checked, reduced motion and reduced transparency handled. Class names are the contract for builders. Placeholder crest SVG (no "Convience") | `docs/design/visual.md`, `src/css/tokens.css`, `src/css/app.css`, `src/icons/icon.svg`, `src/icons/icon-maskable.svg` | CSS ready to use, class list |
| **Jade** marketing | All user-facing strings for every screen in §2/Wren's list, including `console.*` keys, How it works content and the Resources list (every link in docs Sources + Netlify/Supabase/Anthropic/GitHub/OFF/store links). Fix the password hint to 12. Mark new strings as **New** | `src/strings/en.json`, `src/content/how-it-works.json`, `data/resources.json`, `docs/09-copy-strings.md` | strings file, docs 09 updated |
| **Morgan** pricing analyst | Port `money.mjs` to `_lib/money.ts` with all 34 tests. Add `dealView`, `rankDeals`, `bestTrip` (most list items covered, then least total for whole packs, membership the owner doesn't hold excluded but shown) and their tests. Default settings values (D1–D3, D10, D11 thresholds), labeled ASSUMPTION. Seed the worked example (cost per unit $0.3796, profit $1.1531) as an e2e vector | `_lib/money.ts`, `tests/unit/money.test.ts`, `tests/unit/trip.test.ts`, `docs/03-*.md` | green tests, defaults JSON in report for Leo |
| **Nora** supabase-auth | `_lib/{http,env,auth,supabase}.ts` (port the guard and its 79 cases; N25, N26, N29), every `/api/auth/*` route and `/api/me`, the Supabase mock, the TOTP helper, auth unit and API tests from doc 07's auth plan. Check the migration | `_lib/{http,env,auth,supabase}.ts`, `netlify/functions/auth-*.mts`, `me.mts`, `supabase/**`, `tests/mocks/supabase-mock.mjs`, `tests/helpers/totp.mjs`, `tests/{unit,api}/auth-*.test.ts` | green auth tests, mock running |
| **Otto** agent-console | Console back end: `build-agents.mjs` (frontmatter incl. `display_name`, `personality`, `console_tools`, `knowledge`; body + skills + knowledge bundle → `_generated/agents.json`, never in `dist/`), `/api/agents`, streaming chat (pause_turn cap, refusal and max_tokens handling, history in `conversations`, 30-turn cap, kill switch, budget reserve/settle), `propose_change` → proposals, Approve (step-up via Nora's guard, nonce, Origin, `onlyIfMatch`, re-check policy and `base_sha`, atomic tree→commit→ref `force:false`), reject, usage. S22 path policy with the doc 07 attack list. Anthropic and GitHub mocks | `_lib/{claude,budget,github,path-policy,agents}.ts`, `netlify/functions/{agents,agent-chat,proposals,proposal-approve,usage}.mts`, `scripts/build-agents.mjs`, `tests/mocks/{anthropic,github}-mock.mjs`, `tests/fixtures/anthropic/console-*.json`, `tests/{unit,api}/console-*.test.ts` | green tests, `agents.json` for all 16 agents |
| **Leo** app-engineer | App back end per §1 routes: products, deals (computed views via `money.ts`, sorted), prices (owner entry; leads stay unconfirmed until Confirm; append-only history + latest; price-drop detection writes `alerts` and calls `queueAlertSend`), history, settings (`onlyIfMatch`), favorites (+`restockQty`), alerts, trip. All use `guarded`, `openStore` and `dataHeaders()` | `netlify/functions/{products,deals,prices,history,settings,favorites,alerts,trip}.mts`, `_lib/{settings,catalog,alerts}.ts`, `tests/{unit,api}/app-*.test.ts` | green tests |
| **Remy** netlify-engineer | `netlify.toml` (build, publish `dist`, functions, CSP and headers per the netlify-build-deploy skill, no-cache for `sw.js`/manifest, `ignore` = preview gate S32), `_lib/blobs.ts` + S31 tests, `_lib/upstream.ts` + tests, `build.mjs` (copy, stamp `__BUILD_VERSION__`/`__PRECACHE__` in `sw.js`), `secret-scan.mjs` (doc 07 patterns over `dist/`, source and the function bundle), `preview-gate.sh`, `dev.mjs` (mocks + `netlify dev`, port base, dev env, `AGENTS_ENABLED=true`, `APP_ORIGIN`). **First:** check whether `netlify dev` + local Blobs run here without login. If not, write `scripts/dev-server.mjs` (real handlers, `BlobsServer`, `context.deploy.context='dev'`) | `netlify.toml`, `_lib/{blobs,upstream}.ts`, `scripts/{build,secret-scan,dev,dev-server}.mjs`, `scripts/preview-gate.sh`, `.env.example`, `tests/unit/{blobs,upstream,build}.test.ts` | spike result, green tests, `npm run build` + `scan` pass |
| **Felix** meta-agent | Add `knowledge: knowledge/<folder>` to all 16 agents (Jade → `knowledge/jade`), check `display_name`/`personality`/`console_tools` (none has both tools), update `validate_team.py`, fix N30 (build the fake `ghp_` value at runtime) | `.claude/agents/*.md` (that field only), `knowledge/meta-agent/examples/validate_team.py`, `knowledge/security-expert/examples/path-allowlist.mjs` | validator PASS |
| **Penny** deal-finder (read + web only, no files) | Return in the report: (a) the deal-search system prompt (Sanford/north Orlando, store order, "call `submit_deals` once", nulls, not guesses, retailer page URLs, no Amazon tracking); (b) store → domain list; (c) 10 vending products (Jade's product mix) × 2–3 stores as **sample** leads in the one deal format, with real product page URLs where found and prices marked sample; (d) store links for Resources | none | report |
| **Quinn** qa-engineer | Test harness: `playwright.config.ts` (Chromium projects: iPhone-size 390×844 and 320 px, Pixel-size, desktop; base URL from port base), e2e helpers (log in as owner through the mock incl. TOTP, as user), axe helper, route-coverage test (every function export is `guarded`/`publicRoute`), no-`data/`-import test. Update doc 07 with this build's matrix | `playwright.config.ts`, `tests/e2e/helpers/**`, `tests/unit/{route-coverage,no-data-import}.test.ts`, `docs/07-*.md` | harness ready |

**Wave 1 peer review (parallel):**
- **Vera** (security, can block): Nora's auth + mock, Remy's `netlify.toml`/blobs/upstream/scan/preview gate, Otto's path policy, approve, github, budget and claude, and `agents.json` staying out of `dist/`.
- **Iris**: contract conformance of the Nora, Otto, Leo, Remy and Morgan code (exports, stores, keys, guards, types).
- **Quinn**: Morgan's tests against doc 07's money must-haves; Nora's tests against doc 07's auth plan.
- **Wren** reviews Sable + Jade (fits flows, lengths); **Sable** reviews Wren + Jade (visual feasibility, brand); **Jade** reviews Wren + Sable (voice, brand, never "Convience").
- **Leo** reviews Wren/Sable/Jade as the builder ("is every state specified?").
- **Miles** reviews Penny's report (terms, deal format, domains).
- **Grace** routes Penny's (c) → Miles (W2) and (d) → Jade (W1 fix).

**Wave 1 fix:** Wren, Sable and Jade apply the review requests to their own
files in parallel. When two of them conflict, they write a joint proposal;
Grace decides or escalates. Back-end fixes go into the owners' Wave 2 briefs as the first item.

**Gate 1 → 2:** `npm test` green (money, auth, blobs, upstream, path policy,
console, app); `npm run build` + `npm run scan` pass; `agents.json` has all
16 agents; the local-run method is known; design files are final; every Vera
**block** has an owner and closes before Wave 2's review.

### Wave 2: Screens + remaining back end (7 in parallel)

| Expert | Task | Owns |
|---|---|---|
| **Leo** | App shell (`index.html`: header, footer, tabs), product search/pick, deals list with every field the owner listed + Buy, Confirm price for leads, favorites + history + alerts list + restock quantity, best trip, settings (machine prices, memberships, machines), How it works and Resources pages rendered from Jade's JSON, `api.js`, display formatting (`32¢` / `$15.98`, from server integers only) | `src/index.html`, `src/how-it-works.html`, `src/resources.html`, `src/js/**` except `src/js/pwa.js` and `src/js/auth/**` |
| **Nora** | W1 fixes; auth screens (log in, Google link, sign up, check email, forgot, set new password, no access, MFA setup and step-up for the app) | `src/login.html`, `src/js/auth/**`, her W1 files |
| **Otto** | W1 fixes; Console UI: agent list (name, model, personality, knowledge), chat (live region, text only), proposal diff (`+`/`−` labeled), Approve dialog with TOTP (focus trap), spend today and this month. Assets only from `/console/` (S23) + its test; console strings copied from `en.json` `console.*` | `src/agents.html`, `src/console/**`, `tests/unit/console-assets.test.ts`, his W1 files |
| **Kai** pwa-mobile | Manifest (D12 wording), icons rendered from Sable's SVG (192, 512, maskable, 180), `sw.js` (precache shell; network-first with cache fallback only for `/api/deals*`, `/api/favorites`, `/api/history/*`; refuse only `no-store`, N28; never cache auth, `me`, Console; clear on logout, login, 401), offline page and banner, install hint, push opt-in after a tap, `push.mts`, `alert-send.mts`, `_lib/push.ts` | `src/manifest.webmanifest`, `src/sw.js`, `src/offline.html`, `src/icons/*.png`, `src/js/pwa.js`, `netlify/functions/{push,alert-send}.mts`, `_lib/push.ts`, `tests/unit/sw-*.test.*` |
| **Miles** price-data | Deal search per ADR 0002 (sync start, background run with claim + checkpoints, poll, continue; `APP_ORIGIN` only; internal secret + bearer), `_lib/{validate,stores,off,deal-prompt}.ts` from Penny's report, the OFF lookup, sample data (`tests/fixtures/sample-{products,deals}.json`, `sample: true`), `seed-dev.mjs` (dev/loopback only, refuses production), deal fixtures for the Anthropic mock | `netlify/functions/{deal-search,deal-search-run,deal-jobs,lookup}.mts`, those `_lib` files, `tests/fixtures/sample-*.json`, `tests/fixtures/anthropic/deal-*.json`, `scripts/seed-dev.mjs`, `tests/{unit,api}/deal-*.test.ts` |
| **Remy** | W1 fixes; the whole app runs with `npm run dev` (mocks, seed, functions incl. background and streaming); dependency requests from other experts are routed by Grace | his W1 files, `package.json`/lockfile (from now on) |
| **Quinn** | Write e2e specs from Wren's flows + Jade's strings (role/name selectors): deals math (worked example), phone layout (320/390, no horizontal scroll, targets), favorites/alerts, trip, offline (last saved deals), install manifest, auth flows, `user` → no access + 403 on the API, Console list/chat/propose → diff → Approve with the GitHub mock (checks tree→commit→ref, double click = one commit, stale base), axe | `tests/e2e/*.spec.ts`, `tests/api/route-matrix.test.ts` |

Each UI builder (Leo, Nora, Otto, Kai) ends with phone (390×844) and desktop
screenshots of its screens in `test-results/screens/<agent>/`, using its own
`--port-base` (Leo 9100, Nora 9200, Otto 9300, Kai 9400).

**Wave 2 peer review (parallel):** Wren (flows and HIG), Sable (look and
contrast) and Jade (every string, How it works, Resources) on the screenshots and markup of Leo, Nora, Otto and Kai;
Morgan (money display and server math in deals, trip, leads); Iris
(architecture: routes, stores, guards, no `data/` reads in functions);
Penny (Miles's prompt, validation, labeling of the sample data); Kai (Leo's and Nora's shell for offline and logout cache
clearing); Nora (Otto's Approve step-up and Leo's `api.js` refresh).
**Wave 2 fix:** the owners fix in parallel. **Gate 2 → 3:** every must-fix
is closed, `npm test` is green, `npm run dev` serves every screen, and the e2e
specs run (failures are allowed to be listed).

### Wave 3: Gate + proof + README (5 in parallel)

| Expert | Task |
|---|---|
| **Vera** security (read + Bash, can block) | Full review against docs 05/06, ADR 0003 and the S22, S23, S31, S32, N25–N30 checks: secrets, guards on every route, CSP and headers, cookies, CSRF, path policy, prompt injection, spend, preview isolation, dev overrides unreachable in production, `agents.json` not public. Runs `npm run scan` and the tests. Verdict PASS/BLOCK with findings |
| **Quinn** QA | Full run in real Chromium: unit + API + e2e on phone and desktop sizes, the money vectors, the mocked Approve flow, offline, axe. Defects with owners. Sign-off or not |
| **Remy** | Local run proof: clean `npm ci` → `npm run build` → `npm run scan` → `npm run dev` + a smoke script over the key routes as owner and user (log saved to `test-results/local-run.log`). README: what it is, local dev, tests, Netlify deploy steps (connect repo, build settings, contexts, branch deploys off), every env var by context (docs 05), Supabase owner setup (link to docs 05), GitHub token, rollback |
| **Felix** | N27: reword the agent-safety skill to match the S22 code as built; run the validator |
| **Iris** | Docs sync: `docs/README.md` index (+10, ADR 0004), mark which follow-ups in docs 05/06 are done, check the ADR statuses |

**Wave 3 fix:** blockers go to their owners in parallel; Jade reviews the README
wording. Then Vera and Quinn re-check only the changed parts, in parallel.
**Gate 3 → 4:** Vera PASS, Quinn sign-off, local-run log green, scan clean, README done.

### Wave 4: Ship (main session)

Commit the accepted work (checkpoint commits after each accepted wave are fine;
no push before this wave) and push to `main`, as the owner asked. There is no Netlify deploy
here (no account): the README lists the owner's deploy steps. Grace's final
report covers who did what, which experts ran in parallel, every handoff, risks,
spend ($0 live API; all mocked) and decisions.

## 3. Common rules for every brief (the main session prepends these)

You are working on Snack Deal Finder (Royal Replenish, LLC). Repo
`/home/user/SnackInformation`. Read `CLAUDE.md`, your `knowledge/<folder>/`
first, `docs/08-owner-decisions.md`, and **this file's §0 and §1**. Write only
the files your row owns; ask for anything else with a handoff line. Don't run
`npm install` (Iris and Remy only). Don't commit, push or deploy. Use your own
`--port-base` for servers. No secrets, no live external calls, no retailer
scraping. Money in integer cents, computed on the server. End with the
`team-handoff` report (Answer, Why, Work product as paths + short summary, Risks,
`→ agent: request` lines, Confidence, Files), under 400 words.

## 4. Open items for the owner (working defaults above apply until answered)

1. The §0 defaults: deal search in scope, restock list = favorites with quantity,
   public How it works and Resources, knowledge + skills in the chat prompt.
2. Still open from docs 08: Q20–Q26, D11's warning list (+ a 12th warning), the exact D13 alert text.
3. Divisors for Seminole and Orange are checked against Florida DOR form DR-15DSS before launch.
