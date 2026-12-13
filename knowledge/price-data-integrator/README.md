# Knowledge: price-data-integrator

Read every file here before you answer. Prefer it over memory.

- `docs/retailer-terms-and-suppliers.md`: every price source we chose, with its official terms, and the two excluded APIs
- `docs/open-food-facts-api.md`: Open Food Facts API (v3, rate limits, User-Agent, staging, license)
- `docs/open-prices.md`: Open Prices API endpoints and how we treat its data
- `docs/claude-web-search-tool.md`: the Claude API web search tool
- `examples/off-lookup.mjs`: barcode lookup with User-Agent and backoff, run against a fixture (`node off-lookup.mjs`)
- `examples/web-search-leads.mjs`: web search request and leads from the reply (`node web-search-leads.mjs`)
- `examples/fixtures/`: hand-made samples in the documented response shapes
