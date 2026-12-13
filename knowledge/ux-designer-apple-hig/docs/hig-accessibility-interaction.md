# Apple HIG: Accessibility (interaction rules)

Source: https://developer.apple.com/design/human-interface-guidelines/accessibility (fetched 2026-12)

- **Controls:** iOS default 44×44 pt, minimum 28×28 pt. Leave about 12 pt of
  padding around controls so people don't tap the wrong one. The owner uses
  the app one-handed in a store aisle: we use 44×44 everywhere.
- **Text size:** let people enlarge text, ideally to 200%. Layouts must
  reflow, not clip.
- **VoiceOver:** describe the interface and content. Every icon-only button
  needs a label ("Confirm price", not "checkmark").
- **Contrast:** 4.5:1 for text up to 17 pt; 3:1 for 18 pt or bold.
- **Not color alone:** pair color with a symbol or word.
- **Motion:** with Reduce Motion, use fades instead of slides; avoid blinking.

## Checklist for every screen spec

1. Every tap target 44×44 or bigger, 12 pt apart.
2. Every control has a VoiceOver label and the reading order makes sense.
3. Works at 200% text.
4. States (loading, empty, error, offline) are written and designed.
5. No meaning carried only by color.
