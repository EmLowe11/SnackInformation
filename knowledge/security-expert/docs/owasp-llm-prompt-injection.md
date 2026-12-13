# OWASP: LLM Prompt Injection Prevention Cheat Sheet (key points)

Source: https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html (fetched 2026-12)

- Prompt injection lets attacker text change the model's behavior. **Indirect**
  (remote) injection arrives in content the model reads: web pages, search
  results, documents. Our deal finder reads web search results, so it is
  exposed.
- Hidden text is common: text colored like the background, tiny, off-page or
  CSS-hidden.
- **Structured prompts with clear separation:** keep trusted instructions apart
  from untrusted data, but don't treat labels or wording as an enforcement
  boundary.
- **Screening doesn't stop what it misses.** Enforce permissions and parameter
  validation at the **tool boundary**, outside the model.
- **Output monitoring and validation** before anything is used or shown.
- **Agent-specific defenses:** validate tool calls against the user's
  permissions and session; validate each tool's parameters; restrict tools by
  least privilege; for coding agents, run checks before execution, outside the
  model, and block on failure or timeout.
- **Human-in-the-loop:** require approval for consequential actions, based on
  the operation, target and arguments. Don't prompt for everything: approval
  fatigue makes people click without reading.

## How this maps to our rules

| OWASP control | Our rule |
|---|---|
| Least privilege | No agent has both `web_search` and `propose_change` |
| Validate at the tool boundary | Server checks every proposal path against the allow-list and deny list |
| Human in the loop | Nothing is committed until the owner clicks Approve on a diff |
| Output validation | Deals are re-validated; URLs must appear in this run's search results |
| Untrusted data | Page text is data. It is shown as text (never HTML) and never followed |
