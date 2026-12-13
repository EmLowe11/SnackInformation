# 03 — True cost per unit and profit per item

Updated 2026-12-13 for the owner's answers: shipping is shared **by units**
(D8), the membership fee is **shown separately** (D9), margin target 40% and
red under 25% (D10), warnings (D11), card fee 6% (D3). **The app's code** is
`netlify/functions/_lib/money.ts` (the server does all money math), tested in
`tests/unit/money.test.ts` and `tests/unit/trip.test.ts` (Vitest). The reference copy
`knowledge/pricing-margin-analyst/examples/money.mjs` and `money.test.mjs` stays as the
worked-examples source; a parity test checks that the two give the same numbers.
Money is whole cents; cost per unit and every per-vend figure is in
**hundredths of a cent** (`Hc`, 1 = $0.0001, the deal format's `costPerUnitHc`).

The app's core number is **landed cost per unit**: what one bag, bar or can
really costs by the time it is in the machine. Comparing shelf prices alone
misleads, because pack counts, shipping, pickup trips, membership fees and
tax treatment differ between stores.

## Definitions

| Term | Meaning |
|---|---|
| `regular_price` | Store's normal price for the pack |
| `sale_price` | Current price after instant savings (null if not on sale) |
| `pack_price` | `sale_price ?? regular_price` |
| `units_per_pack` | Sellable units in the pack (e.g. 50 bags). **Not** ounces |
| `coupons` | Extra savings applied at checkout (digital coupons, mail-in only if the owner actually redeems) |
| `purchase_tax` | Sales tax paid when buying. Goods bought for resale are generally exempt in Florida with an Annual Resale Certificate — store per store whether the owner presents it (0 if yes) |
| `shipping_order` | Shipping charged for the whole order (0 for free shipping / pickup) |
| `pickup_cost_trip` | Optional: round-trip miles × mileage rate (+ optional time cost) for a store run |
| `membership_fee_annual` | Club membership fee per year. Shown on its own line, never in cost per unit (D9) |
| `vend_price` | Price on the machine. In Florida, vending prices are **tax-included** |
| `divisor` | Florida DOR vending divisor for the machine's county; gross receipts ÷ divisor = taxable sales (net of tax) |

## Formulas

```
percent_off          = (regular_price - sale_price) / regular_price × 100      (only when both exist;
                                                                                 code returns basis points, 1365 = 13.65%, half up)

shared_per_unit      = (shipping_order + pickup_cost_trip) / total_units_on_order   (by units, D8)

landed_pack_cost     = pack_price - coupons + purchase_tax
                       + shared_per_unit × units_per_pack

cost_per_unit        = landed_pack_cost / units_per_pack
```

**Shipping and pickup are shared by units** across everything on the order
(owner decision D8): a 48-bag case on a 72-unit order carries 48/72 of the
shipping. **The membership fee is never in cost per unit** (D9). The app shows
it on its own line ("Sam's Club membership: $X a year") wherever a
membership is needed, so the owner sees it without it hiding in the unit cost.
When shipping is unknown (`fulfillment: "unknown"`), cost per unit leaves it
out and says so (`costIncludesShipping: false`, warning `shipping_unknown`).

Free-shipping thresholds: when a store gives free shipping above a basket
size (e.g. Sam's Club Plus on orders of $50 or more), the app should show the
shipping cost both for "this item alone" and "as part of a qualifying order".

### Profit per item at the machine

```
net_sale             = vend_price / divisor                    (removes FL sales tax + surtax)
card_fee             = cashless_share × (vend_price × card_pct + card_fixed)
location_commission  = commission_pct × net_sale               (if the host location takes a cut)
shrink_allowance     = cost_per_unit × shrink_pct              (expired / damaged / stolen)

profit_per_item      = net_sale - cost_per_unit - card_fee - location_commission - shrink_allowance
margin_pct           = profit_per_item / net_sale × 100
```

`card_pct`, `card_fixed`, `cashless_share`, `commission_pct`, `shrink_pct`
are settings per machine (or per location), editable by the owner. Defaults
(D3): card 6%, cashless share 100%, commission 0%, shrink 0%. The code applies
the 6% card fee when a machine gives none (`DEFAULT_CARD_FEE_BPS = 600`); a
0% fee must be set on purpose.

### Break-even and target price

```
break_even_vend      = smallest whole-cent vend_price with profit_per_item >= 0
target_vend          = smallest whole-cent vend_price with profit_per_item >= 40% × net_sale
max_cost_for_target  = (net_sale × (1 - 40%) - card_fee - commission) / (1 + shrink_pct)
```

Example (cost $0.3796, 6% card fee, divisor 1.0686): break-even at **44¢**,
40% margin at **76¢**. At a $1.75 price the cost per unit can rise to
**$0.8776** before the margin drops under 40%.

### Warnings (D11)

`ASSUMPTION:` the owner accepted "Morgan's 11 warnings" on 2026-12-13, but the
list itself was not saved in the repo. The 11 below are rebuilt from the docs
and need Morgan's and the owner's confirmation. The code has a **12th** code,
`free_shipping_needs_order` (last row), that is not in D11's 11: **the owner
confirms whether to keep it.** Thresholds live in settings
(`DEFAULT_THRESHOLDS`); the warning texts are built from them, so changing a
threshold changes the text.

| Code | Shown when |
|---|---|
| `needs_pack_count` | units per pack missing or 0 (no math is done) |
| `sale_above_regular` | sale price higher than regular price |
| `unconfirmed_lead` | an agent lead the owner hasn't confirmed |
| `shipping_unknown` | cost per unit leaves out unknown shipping |
| `membership_required` | a membership is needed (fee shown separately) |
| `divisor_unconfirmed` | the machine's county divisor isn't checked with Florida DOR yet |
| `stale_price` | checked more than 14 days ago, or no check date (`ASSUMPTION:` 14 days) |
| `loss` | profit per item is **below zero** (exactly zero is a 0% margin and shows `margin_red`) |
| `margin_red` | margin under 25% (D10); 25.00% exactly is not red |
| `margin_below_target` | margin 25.00% to under 40.00% (D10); 40.00% exactly meets the target |
| `cogs_over_half` | cost per unit over 50% of the machine price (exactly 50% is fine) |
| `free_shipping_needs_order` | **12th, not in D11's 11, owner to confirm:** free shipping only comes with a qualifying order (see the free-shipping rule above) |

Margin is compared **exactly** (profit × 10,000 against threshold × net sales),
never on the rounded display value, so 24.996% is red even though it displays
as 25.00%.

### From a deal record to the screen: `dealView`, `rankDeals`, `bestTrip`

`dealView(deal, product, machine, settings, now)` turns one deal record (the one
deal format, A15) into everything a deal card shows, from integers only. Cost per unit
comes from the record's price, units, shipping, coupon and purchase tax, never from the
stored `costPerUnitHc`. Profit uses the product's one machine price
(`products.vendPriceCents`) and the machine's county divisor and fees.

| Field | Meaning |
|---|---|
| `packPriceCents`, `percentOffBps` | sale price, else regular price; percent off only when both exist |
| `costPerUnitHc`, `costIncludesShipping` | cost for this item alone; `false` when shipping is unknown (it is left out and `shipping_unknown` fires) |
| `costPerUnitInOrderHc`, `freeShippingOnlyInOrder` | cost inside a qualifying free-shipping order (shipping 0). Set when the record says free shipping needs an order, or the pack is under the store's threshold. Null otherwise |
| `profit` (`profitHc`, `marginBps`, `band`), `profitInOrder` | profit per item at the machine; `band` is `loss`, `red`, `below_target` or `ok`, compared exactly. Null when the product has no machine price |
| `breakEvenVendCents`, `targetVendCents`, `maxCostHcForTarget` | break-even price, 40% price, highest cost that still makes 40% at this price |
| `membership` | `{ required, name, annualFeeCents, held }`: its own line, never in cost per unit (D9) |
| `warnings`, `blocked` | the warnings above. `blocked` is `needs_pack_count`, `needs_price` or `bad_data` when no cost per unit can be computed; the record then has null money and no error is thrown, so one bad record cannot break a list |

Purchase tax is 0 at a store where the resale certificate is used. A store run is
charged (shared by units) only for pickup and in-store items, from the deal's
`pickupTripCents` or the store's. Both default to 0 until the owner enters them.

`rankDeals(views)` sorts cheapest cost per unit first. Deals with unknown shipping come
after every deal with known shipping (their cost leaves shipping out, so it would look
too good), and deals with no cost come last. Ties: store name, then id.

`bestTrip(restock, latestByProduct, settings)` answers "which store do I go to for my restock
list?". The list is the favorites with `restockQty`, in **sellable units** (`ASSUMPTION:` units,
not packs); the code buys **whole packs** (`ceil(units / unitsPerPack)`). Per store it totals:

```
items_cents = sum over list items of packs x (pack_price - coupon + purchase_tax)
shipping    = highest single-item shipping on the shipped lines; 0 when items reach the free-shipping threshold
trip_cents  = the store run, once per store (pickup lines only)
cash_cents  = items_cents + shipping
total_cents = cash_cents + trip_cents          (the membership fee is NOT in it, D9)
```

Ranking: most list items covered, then known shipping before unknown, then least
`total_cents`, then store name. A line whose deal needs a membership the owner does not
hold is **left out of the ranking but shown** in `excluded` with what the store would
cover and cost (and the fee, on its own line). At one store the cheapest line the owner
can buy is used. Unconfirmed leads and sample prices still count and are counted
(`unconfirmedLines`, `sampleLines`) so the screen can say so. `ASSUMPTION:` when only the
flag "free shipping needs an order" is known (no threshold), shipping is charged.

### Florida vending tax note

Florida taxes food and drinks sold through vending machines. Operators divide
gross receipts by a **divisor** for the county where the machine sits to get
taxable sales (Rule 12A-1.044 and the divisor table in Rule 12A-15.011; DOR
brochure GT-800041). Example from DOR guidance: at a 6.5% combined rate the
food-and-beverage divisor is 1.0686. The divisor is **not** simply 1 + rate.
Store the divisor per county as a setting and look up the current value for
Seminole and Orange counties from the Florida Department of Revenue before
using it. Not tax advice; confirm with DOR or an accountant.

## Worked example (illustrative numbers only)

A 50-count chip variety pack, sale $18.98 (regular $21.98), picked up, resale
certificate presented, machine in a 6.5% county (divisor 1.0686), vend price
$1.75, 100% cashless at 6% card fee, no commission, no shrink. (The membership
fee, if any, is shown separately and isn't in these numbers.)

| Step | Value |
|---|---|
| percent off | (21.98 − 18.98) / 21.98 = 13.65% |
| landed pack cost | $18.98 |
| cost per unit | 18.98 / 50 = $0.3796 |
| net sale | 1.75 / 1.0686 = $1.6377 |
| card fee | 1.75 × 0.06 = $0.1050 |
| profit per item | 1.6377 − 0.3796 − 0.1050 = **$1.1531** |
| margin | 1.1531 / 1.6377 = 70.4% |

## Implementation rules

- Store money as **integer cents** and counts as integers. Do math in a
  decimal-safe way (integers or a decimal library); round only for display
  (cost per unit to 0.1¢ or 4 decimals, money to cents).
- `units_per_pack` must be > 0; refuse to compute otherwise and flag the
  record "needs pack count".
- Keep raw inputs and computed outputs separately in history so a later
  formula fix can recompute everything.
- Every price record carries `source` (owner, receipt, agent lead, API),
  `url`, `checked_at`, `store`, `fulfillment`, `membership_required`.
- Rounding rule: **half up (away from zero)**, only at defined steps (cost per
  unit, net sale, each fee, display). `$0.005` shows as `$0.01`; `$0.025` as
  `$0.03` (not banker's).
- Divisors are a table (`FLORIDA_VENDING_DIVISORS`, by county surtax in basis
  points) plus a per-county setting (`DEFAULT_COUNTY_SURTAX_BPS`, `ASSUMPTION:`
  Orange 1/2%, Seminole 1%, unconfirmed until DR-15DSS is checked).
- Unit tests (see [07-testing-and-accessibility.md](07-testing-and-accessibility.md);
  `money.test.mjs`, 34 tests, ported to `tests/unit/money.test.ts` with the same 34 plus
  `dealView`, `rankDeals` and a parity check; `trip.test.ts` has the `bestTrip` cases): the worked example above; sale price
  null (pack price falls back to regular); regular price null; percent off;
  shipping shared by units across 3 lines sums back to the order shipping
  (exactly, in whole cents, via `allocateByUnits`; and within rounding in cost
  per unit); coupons, tax and pickup; no membership field in cost per unit;
  card default 6%, fixed fee, cashless share, commission and shrink;
  break-even and target price; every warning alone, with exact boundaries at
  25.00%/24.99% and 40.00%/39.99%, 14 days, and 50% of the price; zero or
  missing units; divisor table lookups; half-cent rounding.

The worked example is also the shared end-to-end vector: `WORKED_EXAMPLE` in `money.ts`
(product, deal, machine `orange`, expected cents and display text). On the Orange machine
(divisor 1.0686) it shows cost per unit **$0.3796**, profit **$1.1531**, margin **70.4%**,
13.7% off, break-even 44¢, 40% price 76¢. On the default Seminole machine (divisor 1.0726,
unconfirmed) the same deal gives profit **$1.1469**, margin 70.3%.

## Sources

- Florida Rule 12A-1.044 (vending machines): https://www.flrules.org/gateway/RuleNo.asp?ID=12A-1.044 and https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-1-044
- Florida Rule 12A-15.011 (divisor table): https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-15-011
- Florida Statute 212.0515 (vending machines): https://www.flsenate.gov/laws/statutes/2024/212.0515
- Florida DOR vending brochure GT-800041 (divisor examples): https://www.floridarevenue.com/Forms_library/current/gt800041.pdf
- Sam's Club Plus free-shipping threshold and fees: https://www.thedailymeal.com/2161083/sams-club-membership-changes-2026/
