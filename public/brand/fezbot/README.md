# Fez bot logo set

Logo concept 3 (the fez bot) approved by the project owner on Nov 25 2026. Original artwork, drawn from basic shapes (rectangles, circles, curves). No borrowed art, no font file:
the wordmark is hand-built from rounded monoline strokes, so there is no font licence.

- `icon-{dark,light}.svg`: full mascot, icon only. `dark` is for dark backgrounds, `light` for light backgrounds.
- `horizontal-{dark,light}.svg`: mascot plus "Tarboush / CIRCUIT STUDIO" wordmark (paths, no live text).
- `icon-small-{dark,light}.svg`: simplified mark for 16 to 64 px (no pins, bigger eyes).
- `app-icon-{dark,light}.svg`: rounded-square app tile. `favicon.svg`: simplified mark on a dark tile.
- PNGs at 16/32/64/256/512 are rendered from the SVGs.

Rebuild: `python3 scripts/brand/build_fezbot.py` then `node scripts/brand/render-fezbot.cjs`.
The app draws the same mascot through `src/components/BrandLogo.tsx`. `docs/ledgers/images.json` lists which app files were replaced by this set and their status.
