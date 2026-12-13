# 03 — True cost per unit and profit per item

Updated 2026-12-13 for the owner's answers: shipping is shared **by units**
(D8), the membership fee is **shown separately** (D9), margin target 40% and
red under 25% (D10), warnings (D11), card fee 6% (D3). Code and tests:
`knowledge/pricing-margin-analyst/examples/money.mjs` and `money.test.mjs`.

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
percent_off          = (regular_price - sale_price) / regular_price × 100      (only when both exist)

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
(D3): card 6%, cashless share 100%, commission 0%, shrink 0%.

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
list itself was not saved in the repo. This list is rebuilt from the docs and
needs Morgan's and the owner's confirmation. Thresholds live in settings.

| Code | Shown when |
|---|---|
| `needs_pack_count` | units per pack missing or 0 (no math is done) |
| `sale_above_regular` | sale price higher than regular price |
| `unconfirmed_lead` | an agent lead the owner hasn't confirmed |
| `shipping_unknown` | cost per unit leaves out unknown shipping |
| `membership_required` | a membership is needed (fee shown separately) |
| `divisor_unconfirmed` | the machine's county divisor isn't checked with Florida DOR yet |
| `stale_price` | checked more than 14 days ago (`ASSUMPTION:` 14 days) |
| `loss` | profit per item is zero or less |
| `margin_red` | margin under 25% (D10) |
| `margin_below_target` | margin 25% to under 40% (D10) |
| `cogs_over_half` | cost per unit over 50% of the machine price |

(`free_shipping_needs_order`, shown when free shipping needs a qualifying
order, is a twelfth note kept from the free-shipping rule above.)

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
  shared by units across 3 lines sums back to the order shipping (within
  rounding); coupons, tax and pickup; card fixed fee, cashless share,
  commission and shrink; break-even and target price; every warning; zero or
  missing units; divisor table lookups; rounding edge cases (e.g. $0.005).

## Sources

- Florida Rule 12A-1.044 (vending machines): https://www.flrules.org/gateway/RuleNo.asp?ID=12A-1.044 and https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-1-044
- Florida Rule 12A-15.011 (divisor table): https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-15-011
- Florida Statute 212.0515 (vending machines): https://www.flsenate.gov/laws/statutes/2024/212.0515
- Florida DOR vending brochure GT-800041 (divisor examples): https://www.floridarevenue.com/Forms_library/current/gt800041.pdf
- Sam's Club Plus free-shipping threshold and fees: https://www.thedailymeal.com/2161083/sams-club-membership-changes-2026/
