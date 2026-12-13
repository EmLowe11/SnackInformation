# 03 — True cost per unit and profit per item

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
| `membership_fee_annual` | Club membership fee per year |
| `vend_price` | Price on the machine. In Florida, vending prices are **tax-included** |
| `divisor` | Florida DOR vending divisor for the machine's county; gross receipts ÷ divisor = taxable sales (net of tax) |

## Formulas

```
percent_off          = (regular_price - sale_price) / regular_price × 100      (only when both exist)

allocated_shipping   = shipping_order × (line_subtotal / order_subtotal)      (allocate by value)
allocated_pickup     = pickup_cost_trip × (line_subtotal / trip_subtotal)      (optional)
allocated_membership = membership_fee_annual / expected_units_per_year_at_store × units_per_pack   (optional, comparison view)

landed_pack_cost     = pack_price - coupons + purchase_tax
                       + allocated_shipping + allocated_pickup (+ allocated_membership)

cost_per_unit        = landed_pack_cost / units_per_pack
```

Allocation by value is the simplest fair rule; allocating by weight is better
for heavy drinks with shipping, if weights are known. Show both "cost per unit
(cash)" and "cost per unit (incl. membership and trip)" so the owner can see
what is driving the difference.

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
are settings per machine (or per location), editable by the owner.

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
$1.75, 100% cashless at 6% card fee, no commission, no shrink.

| Step | Value |
|---|---|
| percent off | (21.98 − 18.98) / 21.98 = 13.6% |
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
- Unit tests (see [07-testing-and-accessibility.md](07-testing-and-accessibility.md)):
  the worked example above; sale price null; regular price null; shipping
  allocation across 3 lines sums back exactly to the order shipping; zero or
  missing units; divisor table lookups; rounding edge cases (e.g. $0.005).

## Sources

- Florida Rule 12A-1.044 (vending machines): https://www.flrules.org/gateway/RuleNo.asp?ID=12A-1.044 and https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-1-044
- Florida Rule 12A-15.011 (divisor table): https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-15-011
- Florida Statute 212.0515 (vending machines): https://www.flsenate.gov/laws/statutes/2024/212.0515
- Florida DOR vending brochure GT-800041 (divisor examples): https://www.floridarevenue.com/Forms_library/current/gt800041.pdf
- Sam's Club Plus free-shipping threshold and fees: https://www.thedailymeal.com/2161083/sams-club-membership-changes-2026/
