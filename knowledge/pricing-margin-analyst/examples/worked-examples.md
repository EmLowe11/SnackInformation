# Worked examples: cost per unit and profit per item

Checked by `money.test.mjs` (run `node --test money.test.mjs`; 5 of 5 pass).
Prices are made up for the examples. Card fee 6% is an `ASSUMPTION:` until
the owner gives the real reader rate (see `docs/08-owner-decisions.md`).

## 1. Cost per unit with shipping shared across an order

Order: one case of 48 chips for **$16.99** and one case of 24 drinks for
**$9.49**. Shipping for the whole order is **$2.50**.

1. Total units on the order: 48 + 24 = 72.
2. Shipping per unit: 250¢ ÷ 72 = 3.4722¢.
3. Chips: 1699¢ ÷ 48 = 35.3958¢, plus 3.4722¢ = **38.87¢ ($0.3887)** per bag.
4. Drinks: 949¢ ÷ 24 = 39.5417¢, plus 3.4722¢ = **43.01¢ ($0.4301)** per can.

Shipping is split **by units**, not by dollars. Split by units unless the owner
picks another rule. A club membership fee is shared the same way over the
units bought in the year (see the `money-math-florida-tax` skill).

## 2. Profit per item

A $1.75 vend in a 1/2% surtax county (divisor 1.0686), paid by card at 6%, for
an item that costs $0.3796 landed.

| Step | Math | Result |
|---|---|---|
| Sales without tax | 175¢ ÷ 1.0686 | $1.6377 |
| Tax (in the price) | 175¢ − 163.77¢ | $0.1123 |
| Card fee | 6% × $1.75 | $0.1050 |
| Profit per item | 1.6377 − 0.1050 − 0.3796 | **$1.1531** |
| Margin | 1.1531 ÷ 1.6377 | **70.41%** |

Card fee is taken on the full $1.75 charged, tax included. Margin is measured
on sales without tax.

## 3. Same item in Seminole County

If Seminole's surtax is 1% (not yet confirmed), the divisor is 1.0726:
175 ÷ 1.0726 = $1.6315, so profit drops by about $0.0062 per vend to $1.1469.
Small per vend, but at 1,000 vends a month that's about $6.20. Store the divisor
on each machine location.
