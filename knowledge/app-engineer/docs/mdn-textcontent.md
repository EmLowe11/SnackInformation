# MDN: Node.textContent (safe text rendering)

Source: https://developer.mozilla.org/en-US/docs/Web/API/Node/textContent (fetched 2026-12)
Related: https://developer.mozilla.org/en-US/docs/Web/API/HTMLElement/innerText

- `textContent` gets or sets the text of a node and all its descendants.
- **Setting** `textContent` removes all of the node's children and replaces
  them with a single text node holding the string. Any `<`, `>` or `&` in the
  string stays literal text: nothing is parsed as HTML.
- `innerHTML` parses HTML, so putting untrusted text in it is a cross-site
  scripting (XSS) risk. MDN recommends `textContent` for plain text.
- `textContent` vs `innerText`: `innerText` is layout-aware (ignores hidden
  text, and reading it triggers a reflow); `textContent` returns all text,
  including `<script>` and `<style>` contents, and is faster.

## Our rule

Product names, store names, page snippets, agent text and anything from an
API are **untrusted**. Render them with `textContent` (or
`document.createTextNode`). Build elements with `createElement`. Never use
`innerHTML`, `insertAdjacentHTML` or `outerHTML` with data. Links from data
go through a URL check (`https:` only) before `a.href` is set.
