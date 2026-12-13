# Playwright: accessibility testing with axe

Source: https://playwright.dev/docs/accessibility-testing (fetched 2026-12)

- Use `@axe-core/playwright`: `new AxeBuilder({ page }).analyze()` returns
  `{ violations, ... }`. Expect `violations` to equal `[]`.
- Limit to WCAG rules with
  `.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])`.
- Scan part of a page with `.include('#id')`, skip parts with `.exclude()`,
  and turn off a rule with `.disableRules(['rule-id'])` (only with a written
  reason).
- For known issues, snapshot a **fingerprint** of violations (rule id and
  targets) instead of the whole result, so the test fails only on new issues.
- Share setup with a **fixture** that builds a configured `AxeBuilder`.
- Automated checks find only some problems. Also test with VoiceOver and
  TalkBack and by keyboard.
