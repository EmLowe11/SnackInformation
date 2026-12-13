---
name: accessibility-wcag
description: "WCAG 2.2 AA accessibility for Snack Deal Finder: contrast, target size, labels, focus, live regions, reduced motion, plain language, and VoiceOver and TalkBack checks. Use when designing, building, writing or testing any screen."
user-invocable: false
---

# Accessibility (WCAG 2.2 AA)

- **Contrast:** 4.5:1 for text, 3:1 for large text and UI parts, including text over glass and in dark mode.
- **Targets:** at least 24×24 CSS px (WCAG 2.5.8); aim for 44×44.
- **Semantics:** real `<button>`, `<a>`, `<label>`, headings in order, landmarks. Every input has a visible label. Icon buttons have an accessible name.
- **Prices for screen readers:** say "Cost per unit 38 cents, profit $1.15", not just symbols. Never show savings or losses by color alone.
- **Dynamic content:** announce job progress, new alerts and errors with `aria-live="polite"` (`assertive` only for errors that block). Move focus to new sheets and back on close.
- **Focus:** visible focus rings; keyboard access to everything; no focus traps.
- **Motion and transparency:** honor `prefers-reduced-motion` and `prefers-reduced-transparency`.
- **Text:** supports 200% zoom and Dynamic Type sizes without loss. Plain language (Jade). Error messages say what to do.
- **Testing:** axe in Playwright on every page, plus manual VoiceOver (iPhone) and TalkBack (Android) passes before release.

Details: `docs/07-testing-and-accessibility.md`.
