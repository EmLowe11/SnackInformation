---
name: front-end-engineering
description: "Front-end engineering standards for the Snack Deal Finder static PWA: semantic HTML, CSS, TypeScript, a small dependency footprint, fetch to /api, and rendering untrusted text safely. Use when writing or reviewing front-end code."
user-invocable: false
---

# Front-end engineering

- **Stack:** semantic HTML, modern CSS (custom properties, container and media queries, `prefers-reduced-motion`, `prefers-color-scheme`), TypeScript compiled to ES modules. Only add a framework or library if the software-architect approves it.
- **Mobile first:** 360 px wide first; one-handed use; large tap targets; key actions within thumb reach.
- **Data:** `fetch('/api/...', { credentials: 'same-origin' })`. Show loading, empty, error and offline states. Poll background jobs with backoff.
- **No secrets** in front-end code, ever. No third-party scripts (the CSP allows only `'self'`).
- **Untrusted text** (model output, product names, page snippets): set `textContent`, never `innerHTML`. If Markdown is needed, use an allow-list sanitizer.
- **Money:** get cents from the API and format with `Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })`. Don't redo profit math in the browser.
- **Wording** comes from Jade (one strings file). **Visual tokens** come from Sable. **Flows** come from Wren.
- Keep performance budgets: the first load is small and fast on a mid-range phone over 4G.
