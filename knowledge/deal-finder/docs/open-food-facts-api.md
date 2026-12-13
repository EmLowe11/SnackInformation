# Open Food Facts API

Source: https://openfoodfacts.github.io/documentation/docs/Product-Opener/api/ (fetched 2026-12)

## Use

Product facts only (name, brand, quantity, images, barcode). **Open Food Facts
has no store prices.** Prices come from Open Prices (separate API) or the owner.

## Versions

- v3 (currently v3.6) is the current read/write API for products:
  `GET https://world.openfoodfacts.org/api/v3/product/{barcode}`.
- v2 is deprecated, but structured search is only in v2:
  `GET https://world.openfoodfacts.org/api/v2/search?...`.

## Rate limits (per IP)

- 15 requests per minute for product reads.
- 10 requests per minute for search queries.
- **Don't use search for search-as-you-type.** Search on submit only.
- If you hit a global limit you get HTTP 503. Retry with exponential backoff.
- For bulk needs, use the data exports, not the API.

## Identify yourself

Send a custom `User-Agent`: `AppName/Version (ContactEmail)`, for example
`SnackDealFinder/0.1 (contact address in env var)`. Keep the contact address in
an environment variable, not in the repo.

## Staging

`https://world.openfoodfacts.net` is the staging server. It uses HTTP basic
auth `off:off`. Use it for tests that write.

## License

Database: Open Database License (ODbL). Images: CC BY-SA. Show attribution
("Product data from Open Food Facts") wherever we show their data.
