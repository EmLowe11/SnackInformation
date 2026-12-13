---
name: team-handoff
description: "How every agent on the Snack Deal Finder team reports and hands work to other agents: through the orchestrator only, with a fixed report shape. Use at the end of every task."
user-invocable: false
---

# Team handoff protocol

Agents never call each other directly. **All handoffs go through the orchestrator**, which decides who works next and runs independent work in parallel.

## End every task with this report
1. **Answer:** the bottom line in 1 to 3 sentences.
2. **Why:** evidence, numbers, sources (dated), and the files you read.
3. **Work product:** drafts, tables, diffs or file paths (between Why and Risks).
4. **Risks:** what could go wrong, and how likely it is.
5. **Handoffs:** one line each, as `→ agent-name: exact request`, or "none". The orchestrator routes these.
6. **Confidence:** high, medium or low, and one reason.
7. `Files:` every file you created or changed.

## Rules
- **Stay in your lane.** If work belongs to another agent, write a handoff instead of doing it.
- **Assume, don't stall.** If an input is missing, write `ASSUMPTION:` and continue. Check `docs/08-owner-decisions.md` first.
- **Partial is fine.** If you hit a limit, return what you have and list what's still unknown under Handoffs.
- **Don't contact anyone outside the team,** and don't push, deploy or commit unless the orchestrator's brief says the owner approved it.
- Never write secrets, tokens or personal data into a report or file.
