import { describe, expect, it } from 'vitest';
import { DEMO_PROJECTS } from '../services/demoProjects';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { getComponentDefinition } from '../catalog/componentCatalog';
import { boardCardWidth } from '../canvas/boardWidth';

type Rect = { id: string; x: number; y: number; w: number; h: number };
const hit = (a: Rect, b: Rect) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

// Board cards got wider when pin labels went to 11px (boardCardWidth). A demo must not put a part or another board on top of a board.
describe('demo projects: nothing sits on top of a board card', () => {
  for (const demo of DEMO_PROJECTS) {
    it(`${demo.id}`, () => {
      const p = demo.project;
      const boards: Rect[] = p.boards.map((b) => { const d = getBoardDefinition(b.boardKind, p.customBoards ?? [], b.revision); return { id: b.id, x: b.x, y: b.y, w: boardCardWidth(d), h: d.height }; });
      const parts: Rect[] = p.components.map((c) => { const d = getComponentDefinition(c.kind, p.customComponents ?? []); const rot = ((c.rotation ?? 0) / 90) % 2 !== 0; return { id: c.id, x: c.x, y: c.y, w: rot ? d.height : d.width, h: rot ? d.width : d.height }; });
      const bad: string[] = [];
      for (const b of boards) for (const q of parts) if (hit(b, q)) bad.push(`${q.id} on ${b.id}`);
      for (let i = 0; i < boards.length; i++) for (let j = i + 1; j < boards.length; j++) if (hit(boards[i], boards[j])) bad.push(`${boards[i].id} on ${boards[j].id}`);
      expect(bad).toEqual([]);
    });
  }
});
