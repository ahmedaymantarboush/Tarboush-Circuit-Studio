/** Boards with a light body (white or pale PCB art) keep dark text in both themes; every other board uses the theme's board ink. */
export function isLightBody(hex: string): boolean {
  const v = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.18;
}
export const DARK_INK = '#0f172a';
export const DARK_INK_MUTED = '#1e293b';
