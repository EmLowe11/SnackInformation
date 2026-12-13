---
name: money-math-florida-tax
description: "The Snack Deal Finder money math: integer cents, percent off, landed cost per unit with shipping and pickup shared by units, membership shown separately, profit per item with the Florida vending tax divisor, card fees, commission and shrink, break-even and warnings. Use for any price, cost, profit or margin calculation or test."
user-invocable: false
---

# Money math and Florida vending tax

All amounts are **integer cents**; cost per unit is in **hundredths of a cent** (`costPerUnitHc`, 1 = $0.0001). Round only for display (half-up to the cent), or at clearly defined steps covered by tests.

```
pack_price         = sale_price ?? regular_price
percent_off        = (regular - sale) / regular × 100            (only if both exist)
shared_per_unit    = (shipping_order + pickup_trip) / total_units_on_order   (by units, D8)
landed_pack_cost   = pack_price - coupons + purchase_tax + shared_per_unit × units_per_pack
cost_per_unit      = landed_pack_cost / units_per_pack           (units, not ounces)
membership         = shown on its own line, NEVER in cost per unit (D9)

net_sale           = vend_price / divisor                         (FL vending prices include tax)
card_fee           = cashless_share × (vend_price × card_pct + card_fixed)
commission         = commission_pct × net_sale
shrink             = cost_per_unit × shrink_pct
profit_per_item    = net_sale - cost_per_unit - card_fee - commission - shrink
margin_pct         = profit_per_item / net_sale × 100
break_even_vend    = smallest whole-cent price with profit >= 0 (target price: profit >= 40% of net)
```

- **Owner settings** (`docs/08-owner-decisions.md`): card fee 6%, cashless 100%, commission 0%, shrink 0% per machine (D3); margin target 40%, red under 25% (D10); 11 warnings (D11, list in `docs/03-true-cost-and-profit.md`, to be confirmed); Seminole and Orange machines (D2).
- **Divisor** per county from the Florida DOR table (Rule 12A-1.044 and 12A-15.011). 1.0686 is the food and beverage divisor for a 1/2% surtax county (6.5% combined, believed to be Orange); a 1% surtax county (believed to be Seminole) uses 1.0726. Both county rates are unconfirmed: check the DOR surtax chart (DR-15DSS) before launch (warning `divisor_unconfirmed`). Table: `knowledge/pricing-margin-analyst/docs/florida-vending-tax.md`. It is **not** 1 + rate. It is stored in settings.
- Purchases for resale are usually tax-exempt with an Annual Resale Certificate. Store per store whether it is used.
- Unknown shipping: cost per unit leaves it out and says so (`costIncludesShipping: false`). Show free-shipping thresholds both "alone" and "in a qualifying order".
- **Worked example (test fixture):** vend $1.75, divisor 1.0686, 100% cashless, 6% card fee → net sale $1.6377. With cost per unit $0.3796: profit $1.1531, margin 70.4%. Break-even 44¢; 40% margin at 76¢.

Code and tests: `knowledge/pricing-margin-analyst/examples/money.mjs`, `money.test.mjs`. Details: `docs/03-true-cost-and-profit.md`.
