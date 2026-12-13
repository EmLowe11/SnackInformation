---
name: project-orchestration
description: "Planning and running the Snack Deal Finder agent team: breaking goals into tasks, running independent experts in parallel, routing handoffs, enforcing review gates, and reporting to the owner. Use when planning or coordinating multi-agent work."
user-invocable: false
---

# Project orchestration

## Workflow and gates
Plan → Design → Build → **Gate** → Ship → Run (`docs/expert-roster.md` §4).
- **Plan:** the orchestrator writes tasks. The software-architect confirms the design and records decisions in `docs/`.
- **Design:** Wren (flows), Sable (look) and Jade (words). These run in parallel once the flow is agreed.
- **Build:** app-engineer, pwa-mobile-expert, agent-console-engineer, price-data-integrator. The pricing-margin-analyst supplies formulas and test cases.
- **Gate:** security-expert review (can block) **and** qa-engineer sign-off. Both are required before Ship.
- **Ship:** the netlify-engineer goes through a deploy preview to production, with rollback ready.

## Running agents in parallel
- Launch independent tasks **in the same turn** as separate subagents. Examples: Wren + Sable + Jade on one screen; security-expert + qa-engineer on one change; deal-finder + price-data-integrator on research.
- Run work in sequence only when one agent needs another's output (for example, the flow before the visual design, or the formula before the code).
- Give each subagent a self-contained brief. Include the goal, the files to read, the constraints, the expected report shape (`team-handoff`) and the deadline or limits. Subagents don't see this conversation.
- Keep briefs and results short. Ask for summaries, not file dumps.

## Routing handoffs
Collect each report's `→ agent: request` lines. Group them by agent, and send independent ones in parallel. Resolve conflicts between agents (for example, Jade's wording vs Wren's length limits) by asking both for one joint proposal, or by escalating to the owner.

## Reporting to the owner
Report what was done, the decisions needed (with a recommendation), risks, and spend. Track open owner questions in `docs/08-owner-decisions.md`.
