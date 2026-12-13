---
name: structured-data-validation
description: "JSON schemas and server-side validation for Snack Deal Finder: the deal schema, change proposals, strict tools, and checking model output before it is stored. Use when defining data shapes or accepting any model or user input."
user-invocable: false
---

# Structured data and validation

- **One schema per shape,** kept in `netlify/functions/_lib/validate.ts` and shared with tests: `Product`, `PriceObservation`, `Deal` (the `submit_deals` input), `Proposal` (the `propose_change` input), `Settings`.
- **Strict tools:** `strict: true`, `additionalProperties: false`, every field required (use `null` for unknown). Money is an **integer in cents**. Counts are integers above 0. Enums for `fulfillment` (`ship`, `pickup`, `delivery`) and `source` (`owner`, `receipt`, `agent_lead`, `catalog`).
- **Never trust the model:** validate again on the server; reject bad URLs (https only, store domain on the allow-list, and the URL must appear in this run's search results); drop deals without units; the server sets IDs, `checked_at` and computed fields.
- **Text from outside** (product names, page snippets, model text) is stored as plain text and shown as text, never as HTML.
- **Proposals:** a path list plus full file contents, checked against the path allow-list (`agent-safety`) before they are stored.
- Return clear 400 errors that name the field. Never echo secrets.

Details: the schema in `docs/02-deal-finder-agent.md` and the proposal schema in `docs/06-agent-console-and-security.md`.
