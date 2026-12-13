---
name: architecture-decisions
description: "The Snack Deal Finder architecture (static PWA plus Netlify Functions plus Netlify Blobs), its repository layout, API routes, data model and how decisions are recorded. Use when designing, building or reviewing any part of the app."
user-invocable: false
---

# Architecture and decision records

- **Shape:** static HTML/CSS/JS from the Netlify CDN (no secrets) → `fetch('/api/...')` with HttpOnly Supabase session cookies → Netlify Functions (TypeScript `.mts`, v2 handler `(req, context) => Response`; each verifies the token and role first) → Supabase Auth (URL + publishable key only), Claude API, GitHub REST, Open Food Facts, and Netlify Blobs.
- **Function types:** sync and streaming (60 s) for `/api/auth/*`, catalog, prices, history, job status, agent list, chat and approve; background (15 min) for `deal-search-run` (one per product, ADR 0002) and `alert-send`; no scheduled functions (D5).
- **Layout:** the front end lives in `src/` (published as is, or built into `dist/`), never at the repo root; `src/agents.html` and `src/console/**` are the Console UI and are on the Console deny list; `data/` is front-end seed and display data only (no function reads it); `netlify/functions/` with `_lib/` (auth, supabase, budget, blobs, claude, github, money, validate) and `_generated/agents.json`; `supabase/migrations/`; `.claude/agents/`; `scripts/build-agents.mjs`; `tests/`; `docs/` (ADRs in `docs/adr/`); `netlify.toml`.
- **Data:** Blobs stores `products`, `prices` (`h/` history, append-only; `latest/` per store; one deal format, A15), `watch`, `alerts`, `push`, plus strong-consistency `deal-jobs`, `proposals`, `settings` (stores, counties, fees; one key) and `usage` (ADR 0001). Supabase holds only `auth.users` and `public.profiles` (ADR 0003); no `sessions` store.
- **Rules:** money in integer cents; the server computes all math and timestamps; model output is rendered as text only; settings (stores, divisors, fees) live in data or settings, not code; budgets live only in env vars (D5).

## Decision records
Record every design decision in `docs/`: the decision, the date, why, and the options rejected. Record owner decisions in `docs/08-owner-decisions.md`. Don't change a recorded decision without the orchestrator and, where needed, the owner.

Details: `docs/05-architecture.md`.
