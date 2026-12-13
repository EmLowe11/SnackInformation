# Showing money: Intl.NumberFormat

Source: https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/NumberFormat/NumberFormat (fetched 2026-12)

- `new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })`.
  When `style` is `"currency"`, `currency` is required. It takes an ISO 4217
  code such as `"USD"` and is normalized to uppercase.
- `currencyDisplay` can be `"symbol"` (default, `$`), `"narrowSymbol"`, `"code"`
  (`USD`) or `"name"` (`US dollars`).
- For currency, the default number of fraction digits is the currency's minor
  units (2 for USD).
- `roundingMode` defaults to `"halfExpand"` (ties round away from zero).
- A `RangeError` is thrown for an invalid enumerated value (for example a bad
  `currency`) or when `minimumFractionDigits` > `maximumFractionDigits`.

## Our rule

Store and compute in **integer cents**. Only turn cents into a string at the
edge, for display: `fmt.format(cents / 100)`. Never parse a formatted string
back into a number.

To show cost per unit with fractions of a cent (for example $0.3796), use
`maximumFractionDigits: 4` on a separate formatter and label it clearly.
