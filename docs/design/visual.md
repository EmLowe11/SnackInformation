# Design: visual system (Sable, Wave 1)

Files: `src/css/tokens.css` (tokens), `src/css/app.css` (components), `src/icons/icon.svg`, `src/icons/icon-maskable.svg`.
Load order: tokens.css, then app.css. Brand: Royal Replenish, dark brown + tan + warm neutral (docs/08 D6). The crest is a placeholder crown with **no text**, so "Convience" cannot appear. Tagline, when shown, is "Where Convenience Reigns Supreme" (Jade's string).

## Principles
- Glass (blur + tint) only on: `app-header`, `tab-bar`, `fab` (solid brown fill, glass edge and shadow), `sheet`, `dialog`, `toast`, `banner--offline`, `chat-composer`. Everything else is solid.
- Body text never sits directly on a translucent area that can show arbitrary content: tab labels use `--text` / `--accent` (not secondary), sheets hold inputs on solid fills.
- Worst-case check for glass: tint over pure black (light) or pure white (dark). Light: text 10.7:1, accent 6.35:1. Dark: text 7.83:1, accent 4.80:1. Note: knowledge says a 70 to 80% tint; we use 80% and avoid secondary text on glass because secondary falls to 4.47:1 at that tint (light).
- Not color alone: savings/loss use words + arrows; leads/samples use dashed/dotted edges + icon + word; diff uses sign + word + strike on removed; chart uses solid vs dashed lines and filled vs hollow dots.

## Contrast table (WCAG 2 ratios, computed by hand from the hex values; re-run `knowledge/ui-designer-apple-liquid-glass/examples/contrast-check.mjs` against tokens.css, see handoff)
| Pair | Light | Dark |
|---|---|---|
| text on surface | 17.24 | 14.96 |
| text on page (bg) | 15.31 | n/a (bg 0.0058 L: about 16) |
| text on sunken | 14.0 | 13.27 |
| text-secondary on surface / page / sunken | 7.17 / 6.37 / 5.83 | 7.76 / n/a / 6.88 |
| accent on surface / page / sunken | 10.20 / 9.06 / 8.29 | 9.18 / 10.1 / 8.15 |
| on-accent on accent (buttons, selected chips) | 10.20 | 9.25 |
| price-down on surface / sunken | 6.64 / 5.40 | 9.51 / 8.44 |
| price-up on surface / sunken | 6.53 / 5.31 | 7.50 / 6.65 |
| warn on surface / sunken | 5.93 / 4.82 | 9.23 / 8.20 |
| info on surface / sunken | 6.45 / 5.24 | 7.80 / 6.92 |
| border-strong (controls, needs 3:1) on surface / page | 3.87 / 3.43 | 4.72 on surface |
| focus ring (accent) vs surface | 10.20 | 9.18 |
| brand-tan on brand-brown (crest only) | 6.51 | same |
| brand-tan on white | about 2.1: decorative only, never text | |

Margin colors (D10): `margin--good` at or above 40%, `margin--ok` 25 to under 40%, `margin--low` under 25%; each carries an arrow glyph and the server's label word ("Low margin" appears in `badge--lowmargin`).

## Tokens (all in tokens.css)
Color (`--bg --surface --surface-sunken --border --border-strong --text --text-secondary --accent --on-accent --brand-brown --brand-tan --price-down --price-up --warn --info --margin-* --diff-add-bg --diff-del-bg --scrim`), glass (`--glass-tint --glass-solid --glass-border --glass-edge --glass-shadow --glass-blur`), spacing `--space-1..7`, radius `--radius-sm/--radius/--radius-lg/--radius-pill`, size `--tap` 44, `--tab-bar-h`, `--header-h`, type (`--font`, `--fs-*` in rem so 200% text reflows, `--fs-price` 32px), motion (`--dur-fast` 200, `--dur` 280, `--dur-slow` 350 ms; `--ease`, `--ease-spring`), z-index scale.
Dark mode is automatic (`prefers-color-scheme`). Prices: add class `num` or use `metric__value`/`price` for tabular numerals.

## Class list (the contract; BEM; maps Wren's section 5)
| Wren component | Classes |
|---|---|
| app-header | `app-header`, `__brand`, `__crest`, `__title`, `__nav`, `__link` (`--fold` hides under 480 px), `__bell`, `__menu` (shown under 480 px, opens the Menu sheet) |
| tab-bar | `tab-bar`, `tab-bar__item` (`aria-current="page"` = active), `__icon` (24 px SVG, filled), `__label`, `__badge` (put the count in the item's accessible name too) |
| app-footer | `app-footer` (inner `nav`) |
| layout | `app`, `app--no-tabs`, `app-main`, `stack`, `stack-lg`, `row`, `row--between`, `grow`, `sr-only`, `skip-link`, `icon`, `muted`, `small`, `num` |
| deal-card | `deal-card`, `--lead` (dashed 2px edge), `--sample` (dotted info edge), `__head`, `__name`, `__store`, `__meta`, `__checked`, `__actions`, `__notconfirmed` |
| price-row | `price-row`, `__was` (strike), `__now`; `metric` (`--cpu`, `--profit`, `--secondary`), `__label`, `__value` |
| badge | `badge` + `--confirmed` (check), `--possible` (?), `--sample` (diamond), `--member` (star), `--lowmargin` (down triangle). Markup must contain the word (for example "Low margin", "Possible deal", "Sample"); the glyph is decorative |
| delta / margin | `delta--down` ("Down 12%"), `delta--up`; `margin--good/ok/low` |
| chip | `chip` (`aria-pressed="true"` adds a check), `chips` |
| button | `button` + `--primary`, `--secondary`, `--danger`, `--buy` (full width), `--block`, `--plain`; disabled = `aria-disabled="true"` plus a `button__reason` line |
| fab | `fab` (56 px, bottom right above tab bar; contains `<svg class="icon">` plus `<span class="fab__label">Add price</span>`) |
| field | `field`, `__label`, `__hint`, `__error` (warning glyph), `input` (`aria-invalid="true"` gives 2px red edge), `input--money`, `input--code`, `select`, `textarea`, `search`, `segmented`, `stepper` (`__btn __value`), `switch` (`__track __thumb`, button with `role="switch"`) |
| lists | `list`, `list__row`, `alert-row` (`--new` adds bar and the word "New."), `__text`, `__time`; `table-wrap`, `table`; `trip-stop` |
| chart | `chart` SVG with `chart__axis __grid __line (--possible dashed) __dot (--possible hollow) __low (green dot) __text`; label the lowest point with text; `chart-facts` row above |
| sheet / dialog / toast | `sheet-backdrop`, `sheet`, `sheet__grabber/__title/__footer`; `dialog-backdrop`, `dialog`, `dialog__actions`; `toast` (put in an `aria-live` region) |
| banner / states | `banner` (`--info`, `--error`, `--offline`), `empty-state` (`__title`), `skeleton` |
| auth | `auth-card`, `auth-card__crest` |
| Console | `agent-card` (`__name __meta`), `spend`, `chat`, `chat-msg` (`--user`, `__who`), `chat-composer`, `diff`, `diff__file`, `diff__code` (a `pre tabindex="0"`), `diff-line` (`--add`, `--del`, `--ctx`) with `diff-line__gutter` and `__text`, `diff__blocked` |

## Specific treatments Wren asked for
- **Low margin:** profit figure keeps normal text color; next to it `badge badge--lowmargin` with the words "Low margin" and a down triangle. Red is a third cue only.
- **Possible deal:** `deal-card--lead` = 2px dashed edge, `badge--possible` ("? Possible deal: check the price"), cost per unit semi-bold (lighter than confirmed), profit shrunk to callout size, "Not confirmed" line (`deal-card__notconfirmed`, warn 5.93:1). Primary button is Confirm price, above Buy.
- **Sample:** `deal-card--sample` dotted info edge + `badge--sample` ("◆ Sample") .
- **Diff gutter:** 4.5rem gutter column with `+` or `−` (CSS) and, in markup, a visually hidden "Added:" or "Removed:" before each line; row tint (add green, remove red tint, text stays `--text` at 11.9:1 or better), removed lines also struck through. The `pre` scrolls sideways.
- **56 px floating add button:** `fab`, brown fill with white or tan plus icon (10.20:1 / 9.25:1), 12 px above the tab bar, right aligned, reaches the thumb. Hidden on screens with a sticky Save.
- **Chart:** line `--accent`; confirmed = solid line, filled dots; possible = dashed line, hollow dots; lowest point = `chart__low` dot plus text label "Lowest 36¢"; always paired with the history table and the three facts row.

## Motion and preferences
200 to 350 ms ease-out transitions (sheet slides up 350 ms, toast and dialog fade, buttons scale 0.97). `prefers-reduced-motion`: animation and transition near zero, sheet fades only, skeleton shimmer off. `prefers-reduced-transparency` and no `backdrop-filter` support: every glass piece becomes a solid `--glass-solid` with a visible border. `prefers-contrast: more`: borders strengthen, glass off, 2px outlines. `forced-colors`: system colors and outlines.

## Layout
Mobile first: single column, `--content-max` 40rem centered; works at 320 px (four tabs of at least 72 px) and 200% text (rem units, wrapping). Tab bar floats 12 px above the bottom with safe-area inset; `app-main` bottom padding clears it. Icon for the tab bar and fab are SVGs drawn by the builder (filled style matching SF Symbols: tag, star, route/map, gear; plus, bell, menu); give them `class="tab-bar__icon"` and `aria-hidden="true"`.

## Icons
`icon.svg` (full-bleed square, usable for 192, 512 and the 180 px Apple touch icon, which must not have transparency) and `icon-maskable.svg` (artwork inside the 80% safe circle). Kai renders the PNGs.

## Open points
- ASSUMPTION: crest is a placeholder crown until the owner approves a vector crest (D6).
- Contrast numbers were computed by hand (no shell available to me); Quinn or Leo please run the checker.
- Glyphs in badges use Unicode with empty alt text (`content: "x" / ""`); older browsers show the glyph and still have the word.
