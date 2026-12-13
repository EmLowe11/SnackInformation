# Knowledge: deal-finder

Read every file here before you answer. Prefer it over memory.

- `docs/claude-web-search-tool.md`: the Claude API web search tool (versions, `allowed_callers`, `max_uses`, domains, location, errors, citations, cost)
- `docs/retailer-terms-and-suppliers.md`: what Sam's Club, Costco, BJ's, Walmart and Vistar allow, and the two excluded APIs
- `docs/open-food-facts-api.md`: product facts by barcode (no prices)
- `docs/open-prices.md`: crowdsourced prices (leads only)
- `examples/web-search-leads.mjs`: build a search request and turn the reply into leads (`node web-search-leads.mjs`)
- `examples/validate-deals.mjs`: server-side check of `submit_deals` output (`node validate-deals.mjs`)
- `examples/fixtures/`: a hand-made sample response in the documented shape
