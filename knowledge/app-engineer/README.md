# Knowledge: app-engineer

Read every file here before you answer. Prefer it over memory.

- `docs/mdn-textcontent.md`: render untrusted text with `textContent`, never `innerHTML`
- `docs/intl-numberformat.md`: showing cents as dollars
- `docs/netlify-functions-api.md`: the function handler, `config` and `context`
- `examples/deal-card.js`: builds a deal card from untrusted data with DOM APIs
- `examples/deal-card-test.mjs`: runs it in Chromium with hostile data and proves nothing executes (`node deal-card-test.mjs`)
- See also `knowledge/netlify-engineer/examples/` for a function with a local test.
