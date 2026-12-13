---
name: royal-replenish-context
description: "Royal Replenish business context: the owner-run vending business in Sanford and north Orlando, FL, what Snack Deal Finder is for, and the owner's open decisions. Use before any plan, feature, price or wording decision."
user-invocable: false
---

# Royal Replenish business context

- **Business:** Royal Replenish, LLC, an owner-run vending business in Sanford and north Orlando, FL (Seminole and Orange counties). Tagline: "Where Convenience Reigns Supreme". One owner does buying, stocking and service.
- **The app:** Snack Deal Finder, an installable PWA on Netlify. For each product it shows the sale price, regular price, percent off, shipping cost or pickup, cost per unit after shipping, profit per item at the machine price, the store, whether a membership is needed, and a direct product link. It saves price history and sends price-drop alerts. An Agent Console lets the owner chat with agents and approve code changes.
- **Fixed architecture:** a static front end plus Netlify Functions for the Claude and GitHub calls. No other servers.
- **Prices come from the owner first.** Retailer price APIs are mostly unavailable or prohibited. Agents find **leads with links**, and the owner confirms them.
- **Who uses it:** the owner, on a phone, often standing in a store aisle with one hand free.
- **Products:** snacks and drinks for combo machines. Price endings suit cashless sales ($1.75 / $2.25 / $2.50 / $3.00). Target cost of goods is 50% of the price or less. See `knowledge/jade/product-mix-and-planogram.md`.

## Owner decisions
Read `docs/08-owner-decisions.md` first. Rows marked OPEN use working defaults. Label anything built on them `ASSUMPTION:` and keep it in settings or data files, never hard-coded.

## Detail
`docs/README.md` (index and decisions in brief), `docs/expert-roster.md` (the team), `knowledge/jade/sanford-orlando-market-context.md` (local market).
