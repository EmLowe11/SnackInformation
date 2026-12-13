# Knowledge: security-expert

Read every file here before you answer. Prefer it over memory.

- `docs/owasp-session-management.md`: entropy, hashed tokens, cookie attributes, timeouts, and our Supabase cookie design (ADR 0003)
- `docs/owasp-csrf.md`: Fetch Metadata, Origin fallback, token patterns, and how our Lax access cookie and GET rule fit
- `docs/owasp-llm-prompt-injection.md`: indirect injection, tool-boundary checks, human approval, mapped to our rules
- `docs/github-fine-grained-tokens.md`: why fine-grained, and our one-repo, Contents-only token
- `examples/request-guards.mjs`: CSRF guard with `Sec-Fetch-Site` and `Origin` (`node request-guards.mjs`)
- `examples/session-token.mjs`: id + verifier session, only a hash stored, idle timeout (`node session-token.mjs`). Reference only: since ADR 0003, Supabase issues the sessions; review them with `knowledge/supabase-auth-engineer/` and `examples/function-guard.mjs` there
- `examples/path-allowlist.mjs`: proposal path checks (ASCII-only paths, dot segments, lowercased deny list at any depth, case collisions with `base_sha`) and content checks (service worker code, secrets) (`node path-allowlist.mjs`)
