# Frontend UX: what the official docs say (and how our code compares)

Docs I actually opened and read (fetched 2026-11-25):
- WCAG 2.2 SC 2.5.8 Target Size (Minimum), https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- WCAG 2.2 SC 2.5.5 Target Size (Enhanced), https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html
- MDN, Pointer events: multi-touch interaction, https://developer.mozilla.org/en-US/docs/Web/API/Pointer_events/Multi-touch_interaction
- Electron, Security checklist (headings only, for the Frontend side of the Electron shell), https://www.electronjs.org/docs/latest/tutorial/security

Earlier in the review I also used web.dev install criteria, MDN touch-action, and the KiCad and JetCAD wiring pages.
I fetched Vite "Building for Production" and React `useRef` but did not read them in detail, so I make no claims from them.

## Target size
- 2.5.8 (AA): targets at least 24x24 CSS px, or enough spacing (a 24px circle on each undersized target must not touch another target).
- 2.5.5 (AAA, "Enhanced"): at least 44x44 CSS px.
- Ours: the coarse-pointer rule gives buttons 44px (meets AAA). Pin hit boxes are 18px (26px on touch screens, where `pointer: coarse` adds 4px each side) and breadboard pin boxes are 12px (6 screen px at 50% zoom). That is below the 24px minimum, and pins are about 14px apart, so 24px circles around neighbouring pins overlap. This does not meet 2.5.8; it is a stated limit (ledger row `pin-hit-area-target-size`), not a conformance claim, and zoom is not evidence of conformance. 44px is physically impossible at that spacing. The desktop chrome still has about 100 buttons near 20px tall. That fails the AA minimum unless spacing saves it. It is mouse-only today, but a 1024x768 touch tablet gets the coarse-pointer rule only if the browser reports `pointer: coarse`.

## Multi-touch with Pointer Events (MDN)
- Cache each pointer's state on `pointerdown`, remove it on `pointerup`/`pointercancel` (MDN also removes it on `pointerout`/`pointerleave`).
- Set `touch-action: none` on the gesture surface so the browser does not take over the gesture.
- Ours matches: we track pointers in a map, handle up and cancel, and the canvas has `touch-action: none`.
- Disagreement found and fixed (this branch): our pin and push-button `pointerdown` handlers stopped propagation without caching the pointer, so a pinch that began on a pin did nothing. Real-touch test in headless Chrome showed it. Fixed with a test written first.
- We do not remove pointers on `pointerleave`/`pointerout`: with pointer capture that would drop fingers on movement. We rely on up/cancel only. Deliberate difference from the MDN demo.

## Electron security checklist (headings only, Security team owns the audit)
The page lists 20 items (context isolation, sandbox, CSP, navigation limits, `shell.openExternal`, IPC sender validation, fuses...). Frontend impact: our app must work under a strict CSP, which means avoiding inline scripts and `eval`. The Security team should check this against our build. I have not audited the Electron main process.

## Still not done
Inline 8-9px text contrast is not audited. The brand-logo button is 98x24.
