# Apple HIG: Accessibility (visual rules)

Source: https://developer.apple.com/design/human-interface-guidelines/accessibility (fetched 2026-12)

## Contrast minimums

| Text size | Weight | Minimum contrast |
|---|---|---|
| Up to 17 pt | All | 4.5:1 |
| 18 pt and up | All | 3:1 |
| All | Bold | 3:1 |

If the default look can't meet these, at least offer a higher-contrast scheme
when **Increase Contrast** is on. Check both light and dark appearance.
Prefer system-defined colors; they have accessible variants.

## Size and spacing

- Text should be adjustable, ideally to **200%** (Dynamic Type; on the web,
  use `rem` and let the page reflow).
- Controls on iOS: **44×44 pt default**, 28×28 pt minimum. We use 44×44 CSS px.
- Spacing matters as much as size: about **12 pt of padding** around
  elements with a bezel.

## Color and motion

- **Don't convey information with color alone.** Add a shape or symbol
  (for example a check mark in a green circle, an X in a red octagon). For us:
  price drops get a ↓ arrow and the word "Down", not just green.
- Be careful with fast or blinking animation. With Reduce Motion, tighten
  springs, cut bounce, and replace x/y/z movement with fades.
