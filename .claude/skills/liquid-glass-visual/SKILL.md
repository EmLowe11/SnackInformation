---
name: liquid-glass-visual
description: "Apple Liquid Glass visual design for Snack Deal Finder: translucent materials, depth, typography, color, motion and keeping text readable over glass, with the Royal Replenish brand. Use when designing or reviewing the look of any screen."
user-invocable: false
---

# Liquid Glass visual design

- **Glass is for controls and navigation** (tab bar, toolbars, sheets, floating buttons), not for content. Content sits on solid, calm surfaces.
- **Material:** translucent background with `backdrop-filter: blur()` and saturation, a thin light border, and a soft shadow for depth. Always provide a solid fallback (`@supports not (backdrop-filter: ...)`) and honor `prefers-reduced-transparency`.
- **Legibility first:** text over glass must reach **4.5:1** (3:1 for large text) against the worst-case background behind it. Add a tint layer if needed.
- **Type:** the system font stack (`-apple-system, system-ui, ...`), a clear scale, and tabular numerals for prices (`font-variant-numeric: tabular-nums`).
- **Color:** Royal Replenish dark brown and tan as accents, plus neutrals; light and dark themes; green and red for savings and losses, **always with a label or icon too**.
- **Motion:** short, physical transitions (200 to 350 ms). Turn them off with `prefers-reduced-motion`.
- **Deliver design tokens** (CSS custom properties for color, radius, blur, spacing and type) in one file for the app-engineer.
- Brand files: `knowledge/jade/`. Never use the misspelled crest ("Convience").
