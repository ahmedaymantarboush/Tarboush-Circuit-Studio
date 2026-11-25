/** Hand-built monoline glyphs for the "Tarboush / CIRCUIT STUDIO" wordmark (original art, no font file).
 *  Same table as scripts/brand/build_fezbot.py. y=0 top, y=40 baseline for capitals, x-height top at y=12. */
export const GLYPHS: Record<string, [number, string]> = {
  T: [26, 'M0 0H26M13 0V40'],
  a: [30, 'M28 26A14 14 0 1 0 0 26A14 14 0 1 0 28 26M28 12V40'],
  r: [22, 'M2 12V40M2 26Q2 12 20 14'],
  b: [32, 'M2 0V40M30 26A14 14 0 1 0 2 26A14 14 0 1 0 30 26'],
  o: [30, 'M28 26A14 14 0 1 0 0 26A14 14 0 1 0 28 26'],
  u: [30, 'M2 12V28A12 12 0 0 0 26 28M26 12V40'],
  s: [30, 'M24 18Q22 12 14 12Q3 12 3 21Q3 26 14 26Q25 26 25 32Q25 40 14 40Q4 40 2 34'],
  h: [31, 'M2 0V40M2 26Q2 12 15 12Q27 12 27 26V40'],
  C: [34, 'M32 8A18 20 0 1 0 32 32'],
  I: [6, 'M2 0V40'],
  R: [32, 'M2 40V0H16Q30 0 30 11Q30 22 16 22H2M16 22L30 40'],
  U: [34, 'M2 0V24A15 16 0 0 0 32 24V0'],
  S: [32, 'M30 8Q28 0 16 0Q2 0 2 10Q2 20 16 20Q30 20 30 30Q30 40 16 40Q4 40 2 32'],
  D: [34, 'M2 0V40H14Q32 40 32 20Q32 0 14 0H2'],
  O: [34, 'M33 20A16 20 0 1 0 1 20A16 20 0 1 0 33 20'],
};

/** Path data and total width for a line of text, glyphs placed left to right. */
export function wordmarkPaths(text: string, gap: number): { items: { x: number; d: string }[]; width: number } {
  const items: { x: number; d: string }[] = [];
  let x = 0;
  for (const ch of text) {
    if (ch === ' ') { x += 22; continue; }
    const g = GLYPHS[ch];
    if (!g) continue;
    items.push({ x, d: g[1] });
    x += g[0] + gap;
  }
  return { items, width: x - gap };
}
