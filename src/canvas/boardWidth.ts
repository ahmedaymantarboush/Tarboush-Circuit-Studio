import type { BoardDefinition } from '../types/circuit';

/** Pin label text size on a board card, in px (at 100% canvas zoom). Not below 11 (see minFontSize.test.ts). */
export const PIN_LABEL_PX = 11;
/** Width of one monospace glyph at PIN_LABEL_PX (0.6 em for the usual monospace faces; 0.62 leaves a little room). */
export const PIN_LABEL_CHAR_PX = PIN_LABEL_PX * 0.62;
/** A label starts 16px from its pin (pinLabelStyle). */
export const PIN_LABEL_OFFSET = 16;
/** The "MCU" die box in the middle of a board card is 58px wide; keep 8px clear on each side of it. */
export const DIE_BOX_PX = 58;
export const DIE_CLEAR_PX = 8;

/** Labels longer than this many characters are cut with an ellipsis on the card (the hover tip shows the full label), so one long name does not make the whole card huge. */
export const PIN_LABEL_MAX_CHARS = 16;
/** The most px a label may take on a card (see pinLabelStyle). */
export const PIN_LABEL_MAX_PX = Math.ceil(PIN_LABEL_MAX_CHARS * PIN_LABEL_CHAR_PX);

const labelPx = (labels: string[]) => Math.ceil(Math.max(0, ...labels.map((l) => Math.min(l.length, PIN_LABEL_MAX_CHARS))) * PIN_LABEL_CHAR_PX);

/**
 * The width of a board card in px. A board is as wide as the catalog says, or wider when its longest left and right pin labels,
 * at PIN_LABEL_PX, would not fit on either side of the die box. Pin positions (right-hand pins sit at this width) and the card use it.
 */
export function boardCardWidth(def: Pick<BoardDefinition, 'width' | 'pins' | 'isBareMcu'>): number {
  const left = def.pins.filter((p) => p.side === 'left').map((p) => p.label);
  const other = def.pins.filter((p) => p.side !== 'left').map((p) => p.label);
  const middle = def.isBareMcu ? 0 : DIE_BOX_PX + 2 * DIE_CLEAR_PX;
  const need = (left.length ? labelPx(left) + PIN_LABEL_OFFSET : 0) + (other.length ? labelPx(other) + PIN_LABEL_OFFSET : 0) + middle;
  return Math.max(def.width, need);
}
