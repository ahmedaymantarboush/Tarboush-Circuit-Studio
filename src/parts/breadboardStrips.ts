// Half-size breadboard (BB-400, BPS BB300/BB400 sheet, Jameco copy): 300 circuit tie-points = 60 five-hole strips, plus 100 rail tie-points.
// The 60 strips are 30 numbered positions with two strips each: rows a to e (upper) and rows f to j (lower), split by the centre channel.
// Each strip is one net. The four rails are four separate nets. This file is the single place that knows the pin ids and their geometry.
// The mini board (BB-170) is the same idea without rails: 17 columns, each split by the centre notch into two 5-hole strips, 34 strips.
import type { PinDef } from '../types/circuit';

export const BB_HALF_KIND = 'breadboard-half';
export const BB_POSITIONS = 30;
export type BbHalf = 'AE' | 'FJ';

/** Body size in px, hole pitch along a row, and the x of position 1. */
export const BB_W = 408;
export const BB_H = 150;
export const BB_PITCH = 12;
export const BB_X0 = 30;
/** y of the pin of each strip, and of the four rails. */
export const BB_Y: Record<BbHalf, number> = { AE: 54, FJ: 106 };
export const BB_RAIL_Y = { TOP_PLUS: 12, TOP_MINUS: 26, BOT_PLUS: 128, BOT_MINUS: 142 } as const;
export const BB_RAIL_X = 14;
export const BB_RAIL_IDS = ['TOP_PLUS', 'TOP_MINUS', 'BOT_PLUS', 'BOT_MINUS'] as const;

export const bbStripId = (position: number, half: BbHalf): string => `C${String(position).padStart(2, '0')}_${half}`;
export const bbStripX = (position: number, x0: number = BB_X0): number => x0 + (position - 1) * BB_PITCH;

/** Mini breadboard (BB-170): 17 columns, two strips each, no rails. The strip ids are the half board's style (C01_AE, C01_FJ). */
export const BB_MINI_KIND = 'breadboard-mini';
export const BB_MINI_POSITIONS = 17;
export const BB_MINI_W = 210;
export const BB_MINI_H = 102;
export const BB_MINI_X0 = 9;
export const BB_MINI_Y: Record<BbHalf, number> = { AE: 25, FJ: 77 };

/** What differs between the two boards. The drawing, the pin list and the old-id table all read this. */
export interface BbLayout {
  kind: string;
  name: string;
  positions: number;
  width: number;
  height: number;
  x0: number;
  y: Record<BbHalf, number>;
  rails: boolean;
  /** Positions that carry a number in the centre channel. */
  numbered: readonly number[];
  /** Old pin id -> strip. */
  legacy: Readonly<Record<string, string>>;
}

/**
 * Old pin ids (6 sample pins, one per strip) to the strip they meant. A saved wire on ROW_n was on one strip; the upper half
 * (rows a to e, nearest the top edge, where the old pins were drawn) of position n keeps it on one strip.
 */
export const BB_LEGACY_ALIAS: Readonly<Record<string, string>> = Object.freeze({
  ROW_1: 'C01_AE',
  ROW_5: 'C05_AE',
  ROW_10: 'C10_AE',
  ROW_15: 'C15_AE',
  ROW_20: 'C20_AE',
  ROW_25: 'C25_AE',
});

/**
 * The mini board used to have 4 pins, COL_1, COL_5, COL_10 and COL_15, one per whole column. No old pin could reach the lower strip, so every
 * saved wire on COL_n goes to the upper strip (rows a to e, where the old pins were drawn) of column n: each old net stays exactly what it was.
 */
export const BB_MINI_LEGACY_ALIAS: Readonly<Record<string, string>> = Object.freeze({
  COL_1: 'C01_AE',
  COL_5: 'C05_AE',
  COL_10: 'C10_AE',
  COL_15: 'C15_AE',
});

export const BB_LAYOUTS: Readonly<Record<string, BbLayout>> = Object.freeze({
  [BB_HALF_KIND]: {
    kind: BB_HALF_KIND, name: 'half', positions: BB_POSITIONS, width: BB_W, height: BB_H, x0: BB_X0, y: BB_Y, rails: true,
    numbered: [1, 5, 10, 15, 20, 25, 30], legacy: BB_LEGACY_ALIAS,
  },
  [BB_MINI_KIND]: {
    kind: BB_MINI_KIND, name: 'mini', positions: BB_MINI_POSITIONS, width: BB_MINI_W, height: BB_MINI_H, x0: BB_MINI_X0, y: BB_MINI_Y, rails: false,
    numbered: [1, 5, 10, 15, 17], legacy: BB_MINI_LEGACY_ALIAS,
  },
});

/** The layout of a breadboard kind, or undefined for any other part (an own-property check, so 'constructor' and friends are not breadboards). */
export const bbLayoutOf = (kind: string | undefined): BbLayout | undefined =>
  kind !== undefined && Object.prototype.hasOwnProperty.call(BB_LAYOUTS, kind) ? BB_LAYOUTS[kind] : undefined;
export const isBreadboardKind = (kind: string | undefined): boolean => bbLayoutOf(kind) !== undefined;

/** The strips of a board as pins: 34 for the mini, no rails. */
export function breadboardMiniPins(): PinDef[] {
  const pins: PinDef[] = [];
  for (const half of ['AE', 'FJ'] as const) {
    for (let n = 1; n <= BB_MINI_POSITIONS; n++) {
      const x = bbStripX(n, BB_MINI_X0);
      pins.push({ id: bbStripId(n, half), label: `${n} ${half === 'AE' ? 'a-e' : 'f-j'}`, side: 'top', offset: x, x, y: BB_MINI_Y[half], type: 'passive' });
    }
  }
  return pins;
}

/** The pin list of the half breadboard: 4 rails, then 30 upper strips and 30 lower strips. */
export function breadboardHalfPins(): PinDef[] {
  const pins: PinDef[] = [
    { id: 'TOP_PLUS', label: '+ Rail (top)', side: 'left', offset: BB_RAIL_Y.TOP_PLUS, x: BB_RAIL_X, y: BB_RAIL_Y.TOP_PLUS, type: 'vcc' },
    { id: 'TOP_MINUS', label: '- Rail (top)', side: 'left', offset: BB_RAIL_Y.TOP_MINUS, x: BB_RAIL_X, y: BB_RAIL_Y.TOP_MINUS, type: 'gnd' },
  ];
  for (const half of ['AE', 'FJ'] as const) {
    for (let n = 1; n <= BB_POSITIONS; n++) {
      pins.push({ id: bbStripId(n, half), label: `${n} ${half === 'AE' ? 'a-e' : 'f-j'}`, side: 'top', offset: bbStripX(n), x: bbStripX(n), y: BB_Y[half], type: 'passive' });
    }
  }
  pins.push(
    { id: 'BOT_PLUS', label: '+ Rail (bottom)', side: 'left', offset: BB_RAIL_Y.BOT_PLUS, x: BB_RAIL_X, y: BB_RAIL_Y.BOT_PLUS, type: 'vcc' },
    { id: 'BOT_MINUS', label: '- Rail (bottom)', side: 'left', offset: BB_RAIL_Y.BOT_MINUS, x: BB_RAIL_X, y: BB_RAIL_Y.BOT_MINUS, type: 'gnd' }
  );
  return pins;
}

/** The canonical pin id for a pin of a part of `kind`. Only a breadboard has aliases, and each board has its own (ROW_n on the half, COL_n on the mini). */
export function canonicalBreadboardPin(kind: string | undefined, pinId: string): string {
  const legacy = bbLayoutOf(kind)?.legacy;
  return legacy !== undefined && Object.prototype.hasOwnProperty.call(legacy, pinId) ? legacy[pinId] : pinId;
}

interface WireEnd { nodeId: string; pinId: string }
interface WireLike { from?: WireEnd; to?: WireEnd }
interface ProjectLike { components?: Array<{ id: string; kind?: string }>; wires?: WireLike[] }

/**
 * The one resolver for old pin ids. Returns the same wires array when nothing needs to change, otherwise a copy where each end on an old
 * id is on its strip. The solver, the net builder, the exports, the canvas and the project loader all go through this.
 */
export function canonicalBreadboardWires<W extends WireLike>(project: { components?: ProjectLike['components']; wires?: W[] }): W[] {
  const wires = (project.wires ?? []) as W[];
  const bb = new Map<string, string>();
  for (const c of project.components ?? []) if (isBreadboardKind(c?.kind)) bb.set(c.id, c.kind as string);
  if (!bb.size) return wires;
  const fix = (e: WireEnd | undefined): WireEnd | undefined => (e && bb.has(e.nodeId) ? { ...e, pinId: canonicalBreadboardPin(bb.get(e.nodeId), e.pinId) } : e);
  let changed = false;
  const out = wires.map((w) => {
    const from = fix(w.from);
    const to = fix(w.to);
    if (from === w.from && to === w.to) return w;
    if (from?.pinId === w.from?.pinId && to?.pinId === w.to?.pinId) return w;
    changed = true;
    return { ...w, from, to } as W;
  });
  return changed ? out : wires;
}

/** Same as canonicalBreadboardWires, but returns the whole project (same object when nothing changed). */
export function canonicalBreadboardProject<P extends { components?: ProjectLike['components']; wires?: WireLike[] }>(project: P): P {
  const wires = canonicalBreadboardWires(project);
  return wires === project.wires ? project : { ...project, wires };
}
