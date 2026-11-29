/** Boards with a light body (white or pale PCB art) keep dark text in both themes; every other board uses the theme's board ink. */
export function isLightBody(hex: string): boolean {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
}
export const DARK_INK = '#0f172a';
export const DARK_INK_MUTED = '#1e293b';

type RGB = [number, number, number];
const toRgb = (hex: string): RGB | null => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  return m ? ([0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)) as RGB) : null;
};
const lin = (c: number) => ((c /= 255) <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lumOf = ([r, g, b]: RGB) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
/** WCAG contrast ratio between two colours. */
export function contrastRatio(a: RGB, b: RGB): number {
  const [hi, lo] = [lumOf(a), lumOf(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}
const MUTED_ALPHA = 0.72;
/**
 * Text colours for a part card painted with `bodyHex`: white while it reads at 4.5:1, else the dark ink, else black.
 * `muted` is the softer second line; it keeps the soft white only where that still reads at 4.5:1, otherwise it uses the main ink.
 */
export function partCardInk(bodyHex: string): { ink: string; muted: string } {
  const bg = toRgb(bodyHex);
  if (!bg) return { ink: '#ffffff', muted: `rgba(255,255,255,${MUTED_ALPHA})` };
  const white: RGB = [255, 255, 255];
  if (contrastRatio(white, bg) >= 4.5) {
    const blended = white.map((c, i) => c * MUTED_ALPHA + bg[i] * (1 - MUTED_ALPHA)) as RGB;
    return { ink: '#ffffff', muted: contrastRatio(blended, bg) >= 4.5 ? `rgba(255,255,255,${MUTED_ALPHA})` : '#ffffff' };
  }
  const ink = contrastRatio(toRgb(DARK_INK)!, bg) >= 4.5 ? DARK_INK : '#000000';
  return { ink, muted: ink };
}
