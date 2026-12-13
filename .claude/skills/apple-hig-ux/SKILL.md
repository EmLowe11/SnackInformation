---
name: apple-hig-ux
description: "Apple Human Interface Guidelines UX for Snack Deal Finder: flows, information architecture, navigation, forms, feedback and empty states, designed for one-handed use in a store. Use when designing or reviewing any screen or flow."
user-invocable: false
---

# Apple HIG and UX design

- **Main flows:** (1) find the cheapest real cost for a product; (2) enter a price seen in a store, in under 15 seconds; (3) see history and set a price-drop alert; (4) run a deal search and confirm or reject leads; (5) Agent Console: chat, review a diff, Approve.
- **Navigation:** a tab bar with at most 5 tabs (for example Deals, Products, Add Price, Alerts, Console). Push to detail screens, and use sheets for quick entry.
- **Deal card hierarchy:** cost per unit and profit per item first, then store, sale vs regular price, percent off, shipping or pickup, a membership badge, the time checked, and the link. Leads look clearly different from confirmed prices.
- **Forms:** numeric keyboards (`inputmode="decimal"`), sensible defaults, autofill of the last store, inline validation, and nothing lost on errors.
- **Feedback:** every action gives a visible result. Destructive or costly actions (Approve, run a search that costs money) confirm and show their cost.
- **Empty, loading, error and offline states** are designed, not left blank.
- **Reach:** primary actions in the bottom third; tap targets at least 44×44 pt.
- Follow `accessibility-wcag`. Agree wording with Jade, and agree the visual treatment with Sable.
