# 01 — Where snack and drink prices can legitimately come from

Research date: 2026-12-13. Business context: Royal Replenish, a small vending
operator in Sanford and north Orlando, FL (Seminole and Orange counties).

The question for each source: is there an official API, what does it take to
get access, what does it cost, and do the terms forbid scraping? The short
answer is that **almost no retailer in this market offers a usable official
price API to a new small business**, and the big-box sites forbid automated
collection. The app therefore has to be built around *owner-entered prices*
plus *an AI search agent that finds leads and links*, with official APIs used
only where they genuinely apply.

> Not legal advice. Terms of use change; re-read the linked terms before
> building any automated collection against a site.

## Summary table

| Source | Official price API? | Access requirements | Cost | Terms on scraping / automation | Fit for Royal Replenish |
|---|---|---|---|---|---|
| **Sam's Club** | No public product/price API. developer.samsclub.com is for advertisers (campaign management and reporting). | n/a | Membership: Club $60/yr, Plus $120/yr (from May 1, 2026) | Terms prohibit "browsers, spiders, robots, avatars or intelligent agents" to navigate or search the site; site uses bot protection | **High** as a supplier; prices entered by owner or found by search agent; no automated collection |
| **Costco** | No public price API | n/a | Gold Star $65/yr, Executive $130/yr | U.S. terms prohibit "any data mining, bots, spiders, automated tools or similar data" collection | **High** as a supplier; manual / search-agent leads only |
| **BJ's Wholesale** | No public price API | n/a | Club $60/yr, Club+ $120/yr | Terms of Use list "data mining, robots, or similar data" gathering among prohibited uses | Medium (check nearest club locations); manual / search leads only |
| **Walmart** | No self-service product/price API for new developers. Legacy Walmart Affiliate API: third-party integrators report Walmart no longer issues new keys. The Walmart Developer Portal APIs are for marketplace sellers and suppliers, under a license limited to serving suppliers/sellers. Affiliates run through Impact. | Affiliate: Impact application. Marketplace APIs: seller/supplier account | Free | Walmart.com terms bar any "robot, spider, or other automatic device … for any purpose, including monitoring or copying" and also manual monitoring/copying without written consent | Medium as a supplier (Walmart+ / store pickup); manual / search leads only |
| **Amazon (Creators API)** | Yes — Creators API (successor to PA-API 5.0): SearchItems, GetItems, GetVariations, GetBrowseNodes | Amazon Associates member **and at least 10 qualifying sales in the past 30 days**; register in Associates Central | Free | License: Program Content may be used **only** to advertise Amazon and drive sales there; **"your Site must not have price tracking and/or price alerting functionality"**; price data may be cached at most 24 h; no use in a mobile-designed app without written approval; no aggregating/analyzing content without approval | **Not a fit.** A private purchasing tool with price history and alerts is exactly what the license forbids, and a new business won't meet the 10-sales gate |
| **Amazon Business (Product Search API)** | Yes — for Amazon Business customers integrating search into e-procurement | Amazon Business account, developer onboarding, "Business Product Catalog" role approval | Not published | Governed by Amazon Business API terms | Low for now; revisit only if you buy heavily on Amazon Business |
| **Kroger Public API** | Yes — Products API returns `price` (regular + promo) and `nationalPrice`, fulfillment flags, stock level, product page URI | Free developer account; register an app; OAuth2 client credentials | Free; **10,000 calls/day** for the Products API | Official API, so no scraping needed | **Very low for this location.** Kroger has no stores in Central Florida and ended Kroger Delivery in Florida on Feb 1, 2026 (Groveland fulfillment center closed). Prices require a `locationId`, so there is no meaningful local price. Keep only as an optional national benchmark |
| **Open Food Facts** | Product data API (not prices): name, brand, quantity, barcode, images, nutrition | No key for reads; **custom User-Agent required** (`AppName/Version (contact)`); please fill in their API usage form | Free (ODbL data) | Official API; rate limits 15 req/min/IP for product reads, 10 req/min/IP for search; bulk use → download the data dump | **High for the product catalog** (UPC → name, size, image). Not a price source |
| **Open Prices** (Open Food Facts project) | Yes — crowdsourced prices API (`prices.openfoodfacts.org/api/docs`) | No account to read | Free (ODbL) | Official API | Low coverage for U.S. club stores today; can be a minor extra signal. You could also *contribute* your receipts |
| **Vistar** (PFG vending distributor) | No public API; customers order through online portals / app | Open a customer account with a local Vistar account executive | No membership fee; delivery minimums apply (operators report roughly $500–$1,000 for free delivery — verify locally); some report a 2% cash-on-delivery discount | n/a (you are the customer; prices are in your account) | **High once volume justifies it.** Prices come from your account/invoices, entered or imported by you |
| **Other vending/foodservice suppliers** (e.g. Restaurant Depot, local cash-and-carry, Webstaurant-type sites) | Generally no public price APIs | Business membership or account | Varies | Check each site's terms before any automation | Treat like Vistar: owner-entered prices from your account/receipts |
| **Publix / Target / Aldi / Dollar stores** | No public price APIs | n/a | n/a | Check terms; assume automation is not permitted | Publix BOGO sales can beat club prices on single items; good targets for the search agent to *find and link*, with the owner confirming |

## What this means for the app

1. **The owner's own data is the backbone.** Every price in history should be
   a record the owner confirmed: typed in, scanned from a shelf tag/receipt,
   or accepted from a search-agent lead after clicking the link. This avoids
   every scraping prohibition above and gives the most accurate "real cost"
   (actual case price, actual tax treatment, actual pickup).
2. **The Claude web search agent finds leads, not truth.** It searches the web
   (Anthropic runs the search; your app is not crawling retailer sites),
   returns candidate deals with the page URL and the time checked, and the
   owner verifies on the retailer's page before buying. See
   [02-deal-finder-agent.md](02-deal-finder-agent.md). Do **not** pair it with
   the web *fetch* tool aimed at retailer product pages whose terms forbid
   automated access.
3. **Use official APIs where they fit:** Open Food Facts for the product
   catalog (UPC, name, size, image); Kroger only if you ever operate near
   Kroger stores; Amazon Creators API not at all for this purpose.
4. **Price alerts** compare new owner-confirmed or agent-found prices against
   stored history. They must not be built on Amazon Program Content.

## Recommended mix for a new small vending business

| Priority | Source | Why |
|---|---|---|
| 1 | **Sam's Club** (Club or Plus membership) + owner-entered prices | Closest club warehouse option for Sanford; case packs of vending sizes; Plus adds free shipping on orders of $50+ and higher rewards cap. Record in-club and online prices separately (they differ) |
| 2 | **Costco** (Gold Star) + owner-entered prices | Frequently lowest on name-brand variety packs and drinks; compare against Sam's per unit |
| 3 | **Claude web search agent** | Finds current sales (club instant savings, Publix BOGO, Walmart rollbacks, Target circle deals) with links and timestamps; costs cents per search run |
| 4 | **Open Food Facts** | Free UPC → product name/size/image, so each item has one canonical record across stores |
| 5 | **Vistar account** (when monthly volume reaches their delivery minimum) | Delivered, vending-specific sizes and pricing; compare total landed cost against club runs including your drive time |
| Skip | Amazon Creators API, Kroger API (no local stores), any scraping of Walmart/Costco/Sam's/BJ's | License or terms prohibit the use, or the data is not local |

Membership fees are a fixed cost; spread them across expected annual units
when comparing stores (see [03-true-cost-and-profit.md](03-true-cost-and-profit.md)).

## Sources

- Amazon Creators API introduction and prerequisites (10 qualifying sales / 30 days): https://affiliate-program.amazon.com/creatorsapi/docs/en-us/introduction
- Amazon Associates Program Policies and IP License (price tracking/alerting prohibition, 24-hour caching, principal-purpose, mobile, aggregation clauses): https://affiliate-program.amazon.com/help/operating/policies
- Creators API license pointer: https://affiliate-program.amazon.com/creatorsapi/docs/en-us/license-agreement
- Amazon Business Product Search API overview: https://developer-docs.amazon.com/amazon-business/docs/product-search-api-overview
- Kroger quick start (OAuth2 client credentials): https://developer.kroger.com/documentation/public/getting-started/quick-start
- Kroger Products API overview (10,000 calls/day; price, promo, nationalPrice need `filter.locationId`): https://developer.kroger.com/documentation/api-products/public/products/overview
- Kroger ending Florida delivery, closing Groveland hub: https://wusf.org/text/economy-business/2025-11-18/kroger-ending-delivery-service-in-florida-closes-fulfillment-centers and https://www.clickorlando.com/news/local/2025/11/18/kroger-fulfillment-center-in-central-florida-to-close-after-comprehensive-review
- Open Food Facts API introduction (rate limits, User-Agent, v3 current / v2 deprecated, ODbL): https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/
- Open Prices: https://openfoodfacts.github.io/open-prices and https://prices.openfoodfacts.org/api/docs
- Costco terms of use: https://www.costco.com/f/-/terms-and-conditions-of-use
- Sam's Club terms (copy hosted at): https://bstock.com/samsclub/terms-of-use/ — verify current text on samsclub.com; Sam's developer portal (advertising): https://developer.samsclub.com/API/overview/
- BJ's terms of use: https://www.bjs.com/info/terms-of-use/
- Walmart.com terms of use: https://www.walmart.com/help/article/walmart-com--of-use/3b75080af40340d6bbd596f116fae5a0 ; Walmart affiliates terms (Impact): https://affiliates.walmart.com/terms ; Walmart developer terms: https://developer.walmart.com/us-marketplace/docs/terms-and-conditions
- Membership prices (Sam's increase effective May 1, 2026; Costco and BJ's tiers): https://www.thedailymeal.com/2161083/sams-club-membership-changes-2026/ and https://www.nbcnewyork.com/news/national-international/sams-club-raising-membership-prices-next-month/6484264/
- Vistar ordering and minimums (operator reports; verify with an account executive): https://pfgc.com/About/Good-To-Go and https://vendiscuss.net/topic/13573-vistar-questions/

## Open questions to verify before building

- Current Sam's Club / Costco / BJ's terms text on their own sites (some copies above are hosted elsewhere or dated).
- Exact Vistar delivery minimum, fees and catalog for the Orlando-area operating company.
- Which club locations (Sam's, Costco, BJ's, Restaurant Depot) are within the owner's normal driving route, for pickup cost.
