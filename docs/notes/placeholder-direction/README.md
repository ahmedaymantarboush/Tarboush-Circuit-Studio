# The Arabic placeholder inside a .mono field: the render pair

`.mono` sets `direction: ltr` and `text-align: left`, because a value typed into one (a URL, a command, a register
address) is Latin and must not flip. The placeholder is a different thing: when it is a real Arabic sentence it has to sit
on the reading edge, and that is what `.mono.ph-ar::placeholder` in `src/index.css` does.

The pair below is the evidence, taken with the app's own stylesheet and the real `BottomDock` serial send line in Arabic
(`lang='AR'`), in Chrome at 2x, cropped to the field:

| with `ph-ar` | without `ph-ar` |
| --- | --- |
| `with-ph-ar.png` - the Arabic prompt sits at the right edge | `without-ph-ar.png` - the same prompt sits stranded at the left |

Measured on the same element both ways: `getComputedStyle(el, '::placeholder').textAlign` is `right` with the class and
`left` without it, and the class string is `input mono ph-ar` against `input mono`.

How the pair was made: a throwaway vite page mounting `BottomDock` with the serial tab active and `lang='AR'`, a headless
Chrome screenshot of the first `input[placeholder]`, then the same shot with the class removed from the element by hand and
the page reloaded. The source was restored afterwards; `src/__tests__/placeholderDirection.test.tsx` is what holds the rule
and the class in the tree, since jsdom has no placeholder geometry.

Fields this rule reaches: five fields across six elements. The IoT gateway's topic and payload inputs are two elements built
from one shared `mono` constant and one case, and they are counted as one field. The other four are the agent panel's web
address, the agent panel's API-key field (Arabic only when a key is stored in the desktop build or the openai-compat provider is
selected), the serial send line, and the monitor's go-to field. The custom chip dialogs are not among them - they use plain `.input` with `dir` set and translated
placeholders, so this rule never applies there.
