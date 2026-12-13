# Club stores, retailers and suppliers: what their own terms allow

These sources have **no public price API**. Their official terms decide what
we may do. Quotes are from each retailer's terms of use, read in 2026 for
`docs/01-price-data-sources.md`. Re-read the live terms before changing how
the app gets prices.

| Source | Official page | What the terms say | What we do |
|---|---|---|---|
| Sam's Club | https://bstock.com/samsclub/terms-of-use/ (copy; check samsclub.com) · developer portal https://developer.samsclub.com/API/overview/ | Prohibits "browsers, spiders, robots, avatars or intelligent agents" to navigate or search the site. The developer portal is for advertisers only | Owner enters prices; the search agent may *find and link* pages |
| Costco | https://www.costco.com/f/-/terms-and-conditions-of-use | Prohibits "any data mining, bots, spiders, automated tools or similar data" collection | Owner entry and search leads only |
| BJ's Wholesale | https://www.bjs.com/info/terms-of-use/ | Lists "data mining, robots, or similar data" gathering among prohibited uses | Owner entry and search leads only |
| Walmart | https://www.walmart.com/help/article/walmart-com--of-use/3b75080af40340d6bbd596f116fae5a0 | Bars any "robot, spider, or other automatic device … for any purpose, including monitoring or copying" | Owner entry and search leads only |
| Vistar (PFG) | https://pfgc.com/About/Good-To-Go | No public API; customers order through a portal | Owner types prices from their account or invoice |
| Amazon Creators API | https://affiliate-program.amazon.com/help/operating/policies | Associates policies prohibit using Program Content for price tracking or alerts | **Excluded** |
| Kroger Products API | https://developer.kroger.com/documentation/api-products/public/products/overview | Official API (10,000 calls/day), but Kroger has no stores near Sanford and ended Florida delivery | **Excluded** |

## Rules that follow

1. We never fetch, scrape or automate any retailer page. Not with the Claude
   web *fetch* tool either.
2. The Claude **web search** tool is allowed: Anthropic runs the search, and
   we store only the result URL, title, the price text the model reports, and
   the time checked, as a **lead**.
3. A lead becomes a price only when the owner opens the link and confirms it.
4. Membership fees (for example Sam's Club $60 Club or $120 Plus per year, from
   May 1, 2026) are shown **separately**, never spread into cost per unit
   (owner decision D9, 2026-12-13). A lead only says whether a membership is
   needed (`membershipRequired`, `membershipName`).
5. Every lead is stored in the one deal format (`docs/02-deal-finder-agent.md`,
   approved A15): integer cents, `fulfillment: "unknown"` when the page doesn't
   say, `source: "agent_lead"`, `status: "unconfirmed"`, and cost per unit in
   hundredths of a cent, computed by the server.
