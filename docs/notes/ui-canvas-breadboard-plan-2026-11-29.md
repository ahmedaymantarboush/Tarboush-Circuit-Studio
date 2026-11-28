# UI plan for the owner-approved CircuitCanvas.tsx and breadboard work (2026-11-29)

Authority: the owner's WhatsApp message of 2026-11-29 01:05 ("start, do not ask me whether to start; I do not understand the rest"), checked against the user's own channel, and the recorded recommendations in `owner-decisions-2026-11-29.md`. Each item below is its own branch, with the usual Security and QA review. No change outside the stated lines.

## A. CircuitCanvas.tsx: what is on the list (smallest change that does the job)

1. Floating bar cut off at 1024px: CSS only, no change to the .tsx (branch p0/ui-canvas-bar). Done first because it needs no code change.
2. Text under 11px inside the board cards and part labels (the "MCU", "MHz" and "Wi-Fi" labels at 8 to 9.5px, CLOSED/OPEN, chips). These are HTML text in a zoom-scaled layer, so the fix is a floor on the on-screen size, not a font-size change that rescales the art. Needs a render check at 100% zoom and at 50% zoom.
3. Pin hit area: pins are about 14px apart, so 44px is not possible (docs/notes/frontend-ux-docs-study.md). Recommendation: keep the visible pin, widen the invisible hit area to the largest size that does not overlap a neighbour (about 12px), and rely on zoom for the rest. This meets WCAG 2.5.8 (24px minimum, with the spacing exception) and not the AAA 44px target. Stated as a known limit, not hidden.
4. Part label contrast (CAP-MLCC-100nF at 3.2:1 on Pure Analog): colour only.

## B. Breadboard layout (standard half-size board)

Recommendation (owner-decisions section 2): keep the real half-size model, 60 numbered columns, two 5-hole strips per column split by the centre channel (rows a to e and f to j), four separate rails. Today the catalog exposes only 6 of the 60 columns as pins and a pin is a whole column (known gap `breadboard-sample-pins`).
Change: let a wire attach to any of the 60 columns, in each half, as its own net (120 strips), keep the rails as they are, draw the column numbers and the rail marks. No change to the net model: one strip is one net, a perfect conductor, as the validation card says.
Not changed: contact resistance and stray capacitance (still not modelled, still listed in the known gaps).
Open risk: pin ids are saved in projects. Existing ids (ROW_1, ROW_5 and so on) must keep working, so the new ids are added and the old ones stay as aliases of the matching strip.
Test plan: the strip-membership tests in `breadboardCards.test.ts` for every one of the 120 strips, a saved project with the old ids loads unchanged, and a render check that all 60 columns and the numbers are visible at 400px, 1024px and 1366px.
