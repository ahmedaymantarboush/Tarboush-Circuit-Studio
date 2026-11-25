# Responsive audit and touch tests: notes

Docs opened (fetched during this work):
- WCAG 2.2 Understanding 2.5.8 Target Size (Minimum): https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html . Floor is 24x24 CSS px (AA), with spacing and inline-text exceptions.
- WCAG 2.1 Understanding 2.5.5 Target Size: https://www.w3.org/WAI/WCAG21/Understanding/target-size.html . 44x44 CSS px (AAA, "Enhanced"). 
- MDN touch-action: https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action (fetched, page loaded; canvas uses touch-action:none, which is the documented way to take over pan/pinch).

What this means for the design
- Our 44px goal is the AAA target, not the AA floor. The audit script reports under-44 on touch viewports as medium and under-24 should be treated as a real AA failure. Default `--min-target 44`; use `--min-target 24` for an AA-only gate.
- Inline text links are exempt from the size rule; the script skips display:inline links.
- Canvas keeps touch-action:none, so it must provide its own pan/pinch/drag. e2e/touch.mjs checks exactly that with real touch events.

Run
- `node e2e/audit.mjs [--vp NAME] [--strict]` (starts vite itself). Output in e2e/out (report.md, report-*.json, screenshots). Exit 1 on high issues.
- `node e2e/touch.mjs`. Needs google-chrome (`CHROME_PATH` to override) and the devDependency `playwright-core`.
