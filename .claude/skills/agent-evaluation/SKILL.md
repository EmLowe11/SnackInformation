---
name: agent-evaluation
description: "Measuring agent quality for the Snack Deal Finder team: small test sets, scoring, and comparing prompt, model and effort changes. Use before and after changing an agent, and to tune the deal-finder."
user-invocable: false
---

# Agent evaluation

- Keep 5 to 10 test prompts per agent in `tests/agents/<agent>.md`, each with what a good answer must contain and must never contain.
- **Deal-finder checks:** every deal has a real product URL that appeared in the search results; price, units and shipping match the page; `checked_at` is set by the server; no invented stores; it stays within `max_uses`; memberships are flagged.
- **Score** each output pass/fail per check. Track the pass rate, tokens, searches and dollars per run.
- **Compare** one change at a time (prompt, `model` or `effort`). Keep a change only if the pass rate holds or improves at the same or lower cost.
- Prefer lowering `effort` before switching to a smaller model. Measure, don't guess.
- Record the results in `docs/agent-evals.md`, with the date and what changed.
