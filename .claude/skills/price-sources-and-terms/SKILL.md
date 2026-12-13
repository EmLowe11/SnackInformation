---
name: price-sources-and-terms
description: "Which price and product data sources Snack Deal Finder may use and under what terms: owner entry, receipts, Open Food Facts, agent leads, retailer and club store terms, Amazon and Kroger exclusions. Use before connecting, scraping or citing any price source."
user-invocable: false
---

# Price sources and their terms

| Source | Status | Rules |
|---|---|---|
| Owner entry and receipts | **Primary** | Confirmed prices. Record the source and date |
| Claude web-search leads | In | Shown as **leads** with links until the owner confirms them |
| Open Food Facts | In (catalog only) | UPC, name, size, image. Send a custom `User-Agent` (built from `OFF_CONTACT`). Limits: 15 product reads and 10 searches per minute. Cache results. Credit ODbL |
| Vistar and distributor price lists | In (owner-entered) | Enter from the owner's account. No scraping behind a login |
| Sam's Club, Costco, BJ's, Walmart, Target, Publix sites | Links only | Their terms forbid automated collection. No scrapers, no headless browsing of these sites; agent leads must be checked by the owner |
| Amazon Creators API | **Out** | License forbids price tracking and alerts, limits price caching to 24 h, and needs 10 qualifying sales in 30 days |
| Kroger API | **Out for now** | No Kroger stores or delivery in Central Florida since Feb 2026 |

- Never store retailer prices as confirmed without owner action.
- Record a source and a timestamp with every observation.
- New source? Check its terms first and add a row here through the software-architect.

Details: `docs/01-price-data-sources.md`.
