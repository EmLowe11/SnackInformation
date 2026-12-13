# Open Prices (Open Food Facts)

Source: https://prices.openfoodfacts.org/api/docs (OpenAPI 3.0, fetched 2026-12)
Schema: https://prices.openfoodfacts.org/api/schema

## What it is

A crowdsourced database of product prices seen in stores, run by the Open Food
Facts team. Code license AGPL-3.0. Prices come with a proof (receipt or price
tag photo) and a location.

## Endpoints we may use (read only)

| Method and path | Use |
|---|---|
| `GET /api/v1/prices` | List prices; filter by product code and location (paginated: `PaginatedPriceFullList`) |
| `GET /api/v1/prices/{id}` | One price |
| `GET /api/v1/prices/stats` | Price stats (`PriceStats`) |
| `GET /api/v1/products/code/{code}` | Product by barcode |
| `GET /api/v1/locations/nearby` | Locations near a point |
| `GET /api/v1/locations/{id}` | One store location |
| `GET /api/v1/status` | Service status |

Writes (`POST /api/v1/prices`, proofs upload) need `POST /api/v1/auth` with an
Open Food Facts account. We don't write to Open Prices unless the owner
decides to.

Schemas worth knowing: `PriceFull`, `PriceTypeEnum`, `PricePerEnum`,
`DiscountTypeEnum`, `CurrencyEnum`, `LocationTypeEnum`, `ProofTypeEnum`.

## How we treat it

- Coverage of Sanford and Orlando club and grocery stores is thin and prices
  can be old. Show the date of every price and treat Open Prices data as a
  **lead** until the owner confirms it.
- Check the field names in `/api/schema` before writing code. Don't guess them.
