
# Handoff protocol

Every specialist report ends in this shape, so the Project Manager can merge reports without rework.

## Report skeleton
1. **Answer / Recommendation**: the bottom line in 1–3 sentences.
2. **Why**: evidence, numbers and sources (dated).
3. **Risks**: what could go wrong and how likely it is.
4. **Handoffs**: questions another agent must answer, as `→ agent-name: exact question`. Write "none" if there are none.
5. **Confidence**: high, medium or low, plus one reason.

Agent-specific sections (tables, drafts) go between **Why** and **Risks**.

## Rules
- **Stay in your lane.** If the task needs another domain, don't attempt it. Add a handoff instead.
- **Assume, don't stall.** If an input is missing, state an assumption, label it `ASSUMPTION:`, and continue.
- **Respect your word limit** (it's in your agent file). Tables don't count toward it.
- **Partial is fine.** If you hit a turn or search cap, return what you have and list what's still unknown under Handoffs.
- **Never contact anyone outside the team** (see `owner-approval-gate`).
- File paths you created go on a final `Files:` line.
