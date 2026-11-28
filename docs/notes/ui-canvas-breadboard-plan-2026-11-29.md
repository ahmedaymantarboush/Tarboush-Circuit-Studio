# UI plan for the CircuitCanvas.tsx and breadboard work (2026-11-29)

Authority: the owner gave a broad start direction in his WhatsApp message of 2026-11-29 01:05 ("start, do not ask me whether to start; I do not understand the rest"). He did not pick any technical option. The options below are our recommendations, recorded in `owner-decisions-2026-11-29.md`, and go through the usual Security and QA review. Each item below is its own branch, with the usual Security and QA review. No change outside the stated lines.

## A. CircuitCanvas.tsx: what is on the list (smallest change that does the job)

1. Floating bar cut off at 1024px: CSS only, no change to the .tsx (branch p0/ui-canvas-bar). Done first because it needs no code change.
2. Text under 11px inside the board cards and part labels (the "MCU", "MHz" and "Wi-Fi" labels at 8 to 9.5px, CLOSED/OPEN, chips). These are HTML text in a zoom-scaled layer, so the fix is a floor on the on-screen size, not a font-size change that rescales the art. Needs a render check at 100% zoom and at 50% zoom.
3. Pin hit area: pins are about 14px apart, so 44px is not possible (docs/notes/frontend-ux-docs-study.md). Recommendation: keep the visible pin and widen the invisible hit area only as far as the neighbours allow (about 12px). This does NOT meet WCAG 2.5.8: 24px targets, or 24px circles around each centre, overlap at 14px spacing, and zoom is not evidence of conformance. It is a stated limitation (known gap), not a conformance claim. Any real fix needs an equivalent control (for example a pin picker list or a snap-to-nearest-pin on touch), which is a separate proposal.
4. Part label contrast (CAP-MLCC-100nF at 3.2:1 on Pure Analog): colour only.

## B. Breadboard layout (standard half-size board, BB400)

Facts (BPS BB300/BB400 sheet, Jameco copy, https://www.jameco.com/Jameco/Products/ProdDS/2123830.pdf): 300 circuit tie-points = 60 five-hole strips, plus 100 rail tie-points = 400. The catalog's "60 columns" means 60 strips in total. So the half board is 30 numbered positions with two strips each (rows a to e and f to j, split by the centre channel), not 60 positions. This plan keeps BB400 at 60 strips and does not turn it into a larger part. A different board would be a separate part with its own datasheet.

Today the catalog exposes 6 of the 60 strips as pins (ROW_1, 5, 10, 15, 20, 25), one pin per strip (known gap `breadboard-sample-pins`).
Change: every one of the 60 strips becomes an attachable pin with its own net, rails unchanged (four separate rails), column numbers and rail marks drawn.

Alias table (to be fixed in the implementation commit, from the layout below; ROW_n means the strip pin currently at column n): the old id ROW_n maps to the canonical strip id of the same drawn position, upper half (a to e) of position n. The exact mapping table goes into the code and the validation card, and the reviewer checks it against the drawing.
Alias resolver: the solver has no breadboard grouping, a net is the exact endpoint key. So one resolver maps an endpoint to its canonical strip before the solver, the UI wire endpoints and the export read it. Keeping an old pin beside a new one without it would leave two separate nets.
Tests: every strip isolated from its opposite half and from its neighbours; each old id electrically equals its canonical strip; load, save, reload keeps wires, and wire position and visibility are unchanged; four rail pairs independent and each rail isolated from the strips; an intentional jumper joins what it should; the existing legacy rail diagnostic is kept; export (netlist, BOM, SVG) uses canonical ids. Interaction tests (not screenshots alone): create and select a wire on a strip at 100% and at 50% canvas zoom.
Not changed: contact resistance and stray capacitance (still not modelled, still in the known gaps).
Open risk: saved projects keep old pin ids, so the resolver must keep them working for every saved file.
