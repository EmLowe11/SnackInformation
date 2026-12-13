
# Document & print design

## Page setups
| Piece | Size | CSS |
|---|---|---|
| Flyer / proposal page | US Letter 8.5×11 in | `@page { size: Letter; margin: 0.5in; }` |
| Tri-fold pamphlet | Letter landscape, 3 panels × 2 sides | `@page { size: Letter landscape; margin: 0.25in; }` and a `.panel { width: 3.5in }` grid |
| Business card | 3.5×2 in | `@page { size: 3.5in 2in; margin: 0; }` |

## Design rules
- 1–2 brand colors plus a neutral. Contrast ratio of 4.5:1 or more. Body text 10pt or larger in print.
- Safe area: keep text 0.25 in inside the trim. Use web-safe or Google fonts only.
- One clear call to action and a QR placeholder box labeled `[[QR: request-a-machine URL]]`.
- Logos as inline SVG so they stay sharp.
- Use `[[PLACEHOLDER]]` text for unknown details (see `brand-voice-and-copywriting`).

## Render to PDF / PNG
_(In the repo, a render script turns HTML into PDF/PNG. Here, deliver HTML/SVG and the owner can print to PDF from a browser.)_
The output type follows the extension (`.pdf` or `.png`). Uses the preinstalled Playwright, with no install step.

## Checklist before handing off
Renders without errors · no text overflow · placeholders listed · file sizes under 5 MB.
