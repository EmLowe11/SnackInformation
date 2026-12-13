# Apple HIG: Materials (Liquid Glass)

Source: https://developer.apple.com/design/human-interface-guidelines/materials (fetched 2026-12)

- Materials separate foreground (text, controls) from background (content,
  solid colors) and build visual hierarchy by letting color pass through.
- Two kinds: **Liquid Glass** and **standard materials** (blur, vibrancy,
  blending modes).

## Liquid Glass

- It is a **functional layer for controls and navigation** (tab bars,
  sidebars) that floats above the content layer.
- **Don't use Liquid Glass in the content layer.** It makes the hierarchy
  confusing. Our deal cards and price lists are content: solid or standard
  material, not glass.
- **Use Liquid Glass effects sparingly** on custom controls; standard
  components pick it up automatically.
- Two variants:
  - **regular:** blurs and adjusts luminosity behind it to keep text
    legible; scroll edge effects add legibility. Use this by default.
  - **clear:** highly translucent; only for components over visually rich
    backgrounds (photos, media).
- With **clear** glass over bright content, consider a **dark dimming layer
  of 35% opacity** behind it. Not needed over dark content.

## Standard materials

- Pick a material for its **meaning and recommended use**, not the color it
  seems to give: system settings can change how it looks.
- Put **vibrant colors** on top of materials for legible text and symbols.
  Non-vibrant gray symbols on glass are hard to see.

## Web translation (our PWA)

| HIG idea | CSS in our app |
|---|---|
| Regular glass for tab bar / toolbars | `backdrop-filter: blur(20px) saturate(180%)` + a 70–80% opaque tint |
| Clear glass over photos | Lower tint, plus a 35% black dimming layer when the photo is bright |
| Content layer | Solid surfaces (`--surface`), no blur |
| Reduce Transparency / no `backdrop-filter` support | Fall back to an opaque surface (`@supports` and `prefers-reduced-transparency`) |
