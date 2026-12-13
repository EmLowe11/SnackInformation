---
name: money-math-florida-tax
description: "The Snack Deal Finder money math: integer cents, percent off, landed cost per unit with shipping, pickup and membership allocation, profit per item with the Florida vending tax divisor, card fees, commission and shrink. Use for any price, cost, profit or margin calculation or test."
user-invocable: false
---

# Money math and Florida vending tax

All amounts are **integer cents**. Round only for display (half-up to the cent), or at clearly defined steps covered by tests.

```
pack_price         = sale_price ?? regular_price
percent_off        = (regular - sale) / regular × 100            (only if both exist)
allocated_shipping = shipping_order × line_subtotal / order_subtotal
landed_pack_cost   = pack_price - coupons + purchase_tax + allocated_shipping
                     + allocated_pickup (+ allocated_membership, comparison view)
cost_per_unit      = landed_pack_cost / units_per_pack           (units, not ounces)

net_sale           = vend_price / divisor                         (FL vending prices include tax)
card_fee           = cashless_share × (vend_price × card_pct + card_fixed)
commission         = commission_pct × net_sale
shrink             = cost_per_unit × shrink_pct
profit_per_item    = net_sale - cost_per_unit - card_fee - commission - shrink
margin_pct         = profit_per_item / net_sale × 100
```

- **Divisor** per county from the Florida DOR table (Rule 12A-1.044 and 12A-15.011). 1.0686 is the food and beverage divisor for a 1/2% surtax county (6.5% combined, believed to be Orange); a 1% surtax county (believed to be Seminole, the default county) uses 1.0726. Both county rates are unconfirmed: check the DOR surtax chart (DR-15DSS). Table: `knowledge/pricing-margin-analyst/docs/florida-vending-tax.md`. It is **not** 1 + rate. It is stored in settings and checked before launch.
- Purchases for resale are usually tax-exempt with an Annual Resale Certificate. Store per store whether it is used.
- Show "cost per unit (cash)" and "cost per unit (incl. membership and trip)" separately. Show free-shipping thresholds both "alone" and "in a qualifying order".
- **Worked example (test fixture):** vend $1.75, divisor 1.0686, 100% cashless, 6% card fee → net sale $1.6377. With cost per unit $0.3796: profit $1.1531, margin 70.4%.
- Defaults until the owner decides: `docs/08-owner-decisions.md` (D2, D3).

Details: `docs/03-true-cost-and-profit.md`.
