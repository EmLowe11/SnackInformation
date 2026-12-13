# Example: one goal, run in parallel then in sequence

Owner goal: "Add a Price Alerts screen."

## Plan

| Wave | Tasks (run together) | Needs |
|---|---|---|
| 1 Design | Wren: flow and states · Sable: look and tokens · Jade: all wording | `docs/08-owner-decisions.md` (all OPEN, working defaults) |
| 2 Build | pwa-mobile-expert: push subscribe + service worker · app-engineer: screen · netlify-engineer: scheduled function config | Wave 1 outputs |
| 3 Gate | security-expert: review · qa-engineer: tests + sign-off | Wave 2 diff |
| 4 Ship | netlify-engineer: deploy preview → owner OK → production | Both gates pass |

Wave 1 runs as **three subagents in one turn**. Waves run in order because
each needs the one before.

## The brief sent to Wren (subagents don't see our chat, so it's all here)

> Task: design the Price Alerts flow for Snack Deal Finder.
> Context: owner-run vending business, Sanford FL; owner uses an iPhone one-handed in stores.
> Inputs: `docs/08-owner-decisions.md` and `knowledge/ux-designer-apple-hig/`. The owner hasn't decided alert rules: use `ASSUMPTION:` one daily check, alert on a drop of 10% or more, and list it as an open question.
> Must cover: turning alerts on (iPhone needs Home Screen install first, and a tap before the permission prompt), the list of drops, empty state, offline state, turning alerts off.
> Constraints: tab bar is for navigation only; 44×44 targets; not color alone.
> Return (under 300 words): flow table, states, open questions, then handoff lines.

## Report shape expected back

```
Summary: ...
Decisions/assumptions: ASSUMPTION: ...
Open questions: ...
→ ui-designer-apple-liquid-glass: ...
→ jade-vending-marketing: ...
```
