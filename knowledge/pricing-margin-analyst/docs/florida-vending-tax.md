# Florida sales tax on vending machine sales

Sources (fetched 2026-12):
- Rule 12A-1.044, Vending Machines: https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-1-044
- Rule 12A-15.011, Discretionary Sales Surtax on Vending Machine Sales: https://www.law.cornell.edu/regulations/florida/Fla-Admin-Code-Ann-R-12A-15-011
- Statute s. 212.0515 (vending machine sales): http://www.leg.state.fl.us/statutes/index.cfm?App_mode=Display_Statute&URL=0200-0299/0212/Sections/0212.0515.html

## What the rules say

- An operator registers with the Florida Department of Revenue for each county
  where it has machines (Rule 12A-1.044). Tax on vending sales is reported to
  the county where the machine is.
- The vend price **includes** the tax. You don't add tax on top of the price.
  To find the taxable sales, divide gross receipts by a **divisor**.
- The divisor depends on the county's discretionary sales surtax rate
  (Rule 12A-15.011(2)(b)). Food and beverages use one table; other items use
  another.

## Divisors from Rule 12A-15.011(2)(b)

| County surtax | Food and beverage divisor | Other items divisor |
|---|---|---|
| None | 1.0645 | 1.0659 |
| 1/4% | 1.06655 | 1.0683 |
| 1/2% | 1.0686 | 1.0707 |
| 3/4% | 1.0706 | 1.0727 |
| 1% | 1.0726 | 1.0749 |
| 1 1/4% | 1.07465 | 1.0770 |
| 1 1/2% | 1.0767 | 1.0791 |
| 1 3/4% | 1.0788 | 1.0812 |
| 2% | 1.0808 | 1.0833 |

If food and drink sales can't be kept apart from other items in a machine,
the rule says to use the higher divisor.

## How to use it

```
taxable sales = gross receipts ÷ divisor
tax           = gross receipts − taxable sales
```

Example: $1.75 vend in a 1/2% surtax county → 175 ÷ 1.0686 = 163.77¢ taxable,
11.23¢ tax.

## Our counties: CHECK BEFORE USE

- **Orange County** is believed to have a 1/2% surtax → food divisor **1.0686**.
- **Seminole County** (Sanford) is believed to have a 1% surtax → food divisor
  **1.0726**.
- These county rates are **not yet confirmed**. Confirm them on the Florida
  DOR's current surtax rate chart (form DR-15DSS) before the app uses them, and
  record the result in `docs/08-owner-decisions.md`. Surtax rates change on
  January 1 when counties vote new ones.
- Earlier project docs used 1.0686 as "the 6.5% example". That is right for a
  6.5% combined rate (6% state + 1/2% county) but may be wrong for Seminole.
  The app must store a divisor per machine location, not one global value.
- `docs/08-owner-decisions.md` (D2, decided 2026-12-13): machines are in **both
  Seminole and Orange**, each with a county setting. Confirm both divisors
  before launch (Seminole's first, since it is the less certain one).
- In code: `FLORIDA_VENDING_DIVISORS` (this table) and
  `DEFAULT_COUNTY_SURTAX_BPS` in `examples/money.mjs`, tested.
