# Apple HIG: Tab bars

Source: https://developer.apple.com/design/human-interface-guidelines/tab-bars (fetched 2026-12)

- A tab bar lets people **navigate** between top-level sections. **Use it for
  navigation, not actions.** Put actions (Add price, Scan) in a toolbar or on
  the screen.
- **Keep the tab bar visible** as people move between sections. It's fine to
  hide it in a modal view.
- **Use the fewest tabs that make sense.** On iPhone, five or fewer.
  Avoid an overflow ("More") tab.
- **Don't disable or hide tabs**, even when their content is unavailable.
  Show an explanation in the tab instead (for example "No alerts yet").
- **Labels:** short, ideally **one word**.
- **Icons:** use SF Symbols; tab bars use **filled** symbols.
- **Badges:** reserve them for critical information, like a count of new price
  drops. Don't over-use.
- On iOS the tab bar **floats on Liquid Glass** above content. Avoid tab label
  colors that are close to the content background behind it.

## Our tab bar (proposal)

| Tab | Label | SF Symbol (fill) | Badge |
|---|---|---|---|
| Deals | Deals | `tag.fill` | No |
| Items | Items | `list.bullet.rectangle.fill` | No |
| Alerts | Alerts | `bell.fill` | New price drops |
| Agents | Agents | `bubble.left.and.bubble.right.fill` | Proposals waiting |
| Settings | Settings | `gearshape.fill` | No |

The web app can't use SF Symbols directly; Sable draws matching SVG icons.
