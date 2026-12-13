# Knowledge: pricing-margin-analyst

Read every file here before you answer. Prefer it over memory.

- `docs/florida-vending-tax.md`: Florida rules 12A-1.044 and 12A-15.011 and the vending tax divisors
- `docs/intl-numberformat.md`: how to show cents as dollars (MDN)
- `examples/money.mjs`: pack price and percent off, landed cost per unit (coupons, tax, shipping and pickup shared by units; hundredths of a cent, `Hc`), whole-cent shipping split, the Florida divisor table, profit per item with every fee (card fee defaults to 6%, D3), break-even and target price, and the warnings (D11 plus a 12th, `free_shipping_needs_order`, for the owner to confirm), in integer cents. `node money.mjs` runs its own checks and prints a PASS line
- `examples/money.test.mjs`: tests for it (`node --test`, 34 tests, including boundary and threshold tests)
- `examples/worked-examples.md`: the same math step by step, by hand
