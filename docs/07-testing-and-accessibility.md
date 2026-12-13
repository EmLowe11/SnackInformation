# 07 — Testing and accessibility

## Test layers

| Layer | Tool (suggested) | What to cover |
|---|---|---|
| Unit | Vitest (or Node's built-in `node:test`) | Money math (doc 03), divisor lookup, shipping allocation, path allow-list/normalizer, proposal validator, schema validation of agent output, budget ledger, model-alias mapping, agent frontmatter parser |
| Function / API | Vitest calling the exported handlers with `new Request(...)`; `netlify dev` for local runs; `netlify functions:invoke` for scheduled functions | Auth required on every `/api/*`; rate-limit config present; budget refusal; job lifecycle (queued → done/failed); Blobs writes (local sandboxed store) |
| Claude integration | Recorded fixtures (saved real responses) + a small live smoke test run manually | `pause_turn` resume and cap; `refusal`/`max_tokens` handling; web search error object (`content` is an object, not a list); URL check drops invented links; `submit_deals` / `propose_change` input validation |
| GitHub integration | Mock `fetch` for unit tests; a throwaway test repo + its own fine-grained token for an end-to-end check | Atomic commit (tree → commit → ref); stale base SHA → `stale`; double approve → one commit; denied paths never reach GitHub |
| End-to-end | Playwright (Chromium is preinstalled in the cloud dev container) against `netlify dev` or a Deploy Preview | Add product → add price → see cost/unit and profit; deal search job polling; Agent Console chat; propose → diff → approve (with GitHub mocked); offline banner |
| PWA | Lighthouse / Chrome DevTools Application panel, and real phones | Manifest valid (192 + 512 icons, `start_url`, `display`), service worker registers, install on Android Chrome and iOS Safari (Share → Add to Home Screen), push permission only after tap, push received when installed |
| Security | Unit tests + manual checklist | Path traversal cases (`../`, `%2e%2e/`, `netlify\\functions`, unicode look-alikes, `NETLIFY/functions` on case-insensitive assumptions), CSRF (wrong Origin rejected), no secret in any built asset (`grep -r "sk-ant-\|github_pat_" dist/` in CI), CSP present |

### Must-have unit test cases (money)

- Worked example from doc 03 → cost/unit $0.3796, profit $1.1531.
- Sale price missing → uses regular price; percent off not shown.
- Shipping split across three lines sums exactly to the order shipping (no lost cent).
- `units_per_pack` 0 or missing → no computation, record flagged.
- Membership amortization on/off gives two different "best store" answers in a crafted case.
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

`npm ci` → lint → typecheck → unit tests → build → secret scan of the build
output → Playwright e2e with axe against `netlify dev`. Agents must not be
able to modify CI files (see the deny list in doc 06).

## Sources

- WCAG 2.2: https://www.w3.org/TR/WCAG22/
- WCAG 2.2 target size (minimum) 2.5.8: https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- Playwright accessibility testing: https://playwright.dev/docs/accessibility-testing
- axe-core: https://github.com/dequelabs/axe-core
- Netlify CLI functions invoke / local dev: https://docs.netlify.com/build/functions/scheduled-functions/ (developing and debugging section)
- MDN PWA installability (for PWA checks): https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable
