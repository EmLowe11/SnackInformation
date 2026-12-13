---
name: architecture-decisions
description: "The Snack Deal Finder architecture (static PWA plus Netlify Functions plus Netlify Blobs), its repository layout, API routes, data model and how decisions are recorded. Use when designing, building or reviewing any part of the app."
user-invocable: false
---

# Architecture and decision records

- **Shape:** static HTML/CSS/JS from the Netlify CDN (no secrets) → `fetch('/api/...')` with a session cookie → Netlify Functions (TypeScript `.mts`, v2 handler `(req, context) => Response`) → Claude API, GitHub REST, Open Food Facts, and Netlify Blobs.
- **Function types:** sync and streaming (60 s) for auth, catalog, prices, history, job status, agent list, chat and approve; background (15 min) for `deal-search-run`, `price-sweep-run` and `alert-send`; scheduled (30 s) for the daily sweep trigger.
- **Layout:** front end at the root (or `src/` → `dist/`); `netlify/functions/` with `_lib/` (auth, budget, blobs, claude, github, money, validate) and `_generated/agents.json`; `.claude/agents/`; `scripts/build-agents.mjs`; `tests/`; `docs/`; `netlify.toml`.
- **Data:** Blobs stores `products`, `prices` (`h/` history, append-only; `latest/` per store), `watch`, `alerts`, `push`, plus strong-consistency `deal-jobs`, `proposals`, `usage` and `sessions`.
- **Rules:** money in integer cents; the server computes all math and timestamps; model output is rendered as text only; settings (stores, divisors, fees, budgets) live in data or settings, not code.

## Decision records
Record every design decision in `docs/`: the decision, the date, why, and the options rejected. Record owner decisions in `docs/08-owner-decisions.md`. Don't change a recorded decision without the orchestrator and, where needed, the owner.

Details: `docs/05-architecture.md`.
