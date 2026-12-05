/**
 * Board cards got wider when pin labels went to 11px (src/canvas/boardWidth.ts): 53 of 68 boards widen, up to 326px for the
 * STM32F407 Discovery. A project saved before that can have a part or another board placed close to the right of a board, now
 * under the wider card. This finds only the items the wider card newly covers: clear of the card at the board's catalog width
 * (def.width, the old card) and covered by the card at boardCardWidth(def). An item that was already under the old card is not
 * reported, because the wider card did not cause it. Nothing here moves anything: the canvas offers the nudge, the user takes it.
 */
import type { BoardDefinition, ComponentDefinition, TcsProject } from '../types/circuit';
import { boardCardWidth } from '../canvas/boardWidth';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';

export type Rect = { x: number; y: number; w: number; h: number };

export type WidthOverlap = {
  /** The board whose card grew over the item. */
  boardId: string;
  /** The part or board that the wider card now covers. */
  itemId: string;
  itemKind: 'part' | 'board';
  /** How far right the item has to move to sit where it sat before the card widened: the card's width difference. */
  dx: number;
};

export const rectsHit = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A part's box on the canvas. A part turned 90 or 270 degrees swaps its width and height (the same rule demoNoOverlap.test.ts uses). */
export function partBox(c: { x: number; y: number; rotation?: number }, def: Pick<ComponentDefinition, 'width' | 'height'>): Rect {
  const turned = ((c.rotation ?? 0) / 90) % 2 !== 0;
  return { x: c.x, y: c.y, w: turned ? def.height : def.width, h: turned ? def.width : def.height };
}

/**
 * Every part or board that a wider board card now covers, in project order. `dx` is the card's width difference, so moving the
 * item right by it restores the gap it had before the labels widened. An empty list means the project is clear.
 */
export function boardWidthOverlaps(
  project: Pick<TcsProject, 'boards' | 'components'> & { customBoards?: BoardDefinition[]; customComponents?: ComponentDefinition[] },
  resolveBoard: (kind: string, revision?: string) => BoardDefinition = (kind, revision) => getBoardDefinition(kind, project.customBoards ?? [], revision),
  resolvePart: (kind: string) => ComponentDefinition = (kind) => getComponentDefinition(kind, project.customComponents ?? [])
): WidthOverlap[] {
  const found = new Map<string, WidthOverlap>();
  // One item can sit under two cards that were both clear at its old place. It is one item and one nudge, so keep it once, with
  // the largest width difference that applies to it.
  const add = (o: WidthOverlap) => {
    const key = `${o.itemKind}:${o.itemId}`;
    const prev = found.get(key);
    if (!prev || o.dx > prev.dx) found.set(key, o);
  };
  for (const b of project.boards) {
    const def = resolveBoard(b.boardKind, b.revision);
    const wide = boardCardWidth(def);
    const dx = wide - def.width;
    if (dx <= 0) continue; // this board's card did not widen, so it cannot newly cover anything
    const oldCard: Rect = { x: b.x, y: b.y, w: def.width, h: def.height };
    const newCard: Rect = { x: b.x, y: b.y, w: wide, h: def.height };
    for (const c of project.components) {
      const box = partBox(c, resolvePart(c.kind));
      if (!rectsHit(newCard, box) || rectsHit(oldCard, box)) continue;
      add({ boardId: b.id, itemId: c.id, itemKind: 'part', dx });
    }
    for (const other of project.boards) {
      if (other.id === b.id) continue;
      const otherDef = resolveBoard(other.boardKind, other.revision);
      const box: Rect = { x: other.x, y: other.y, w: boardCardWidth(otherDef), h: otherDef.height };
      if (!rectsHit(newCard, box) || rectsHit(oldCard, box)) continue;
      add({ boardId: b.id, itemId: other.id, itemKind: 'board', dx });
    }
  }
  return [...found.values()];
}
