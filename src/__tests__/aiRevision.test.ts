// The AI must see the pins of the board revision the project uses: on an ESP32-P4 v1.4 board GPIO24 and GPIO25 exist, on v1.5.2 they do not.
import { describe, expect, it } from 'vitest';
import type { TcsProject } from '../types/circuit';
import { applyOperations } from '../services/ai/changes';
import { projectContext } from '../services/ai/prompt';

const project = (revision?: string): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: 'esp32-p4', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [], ...(revision ? { revision } : {}) } as any],
  fileGroups: { g: [{ name: 'main.ino', content: '' }] },
  components: [{ id: 'r', kind: 'resistor', x: 300, y: 40, props: { resistance: 1000 } } as any], wires: [],
});
const wireOp = { type: 'add_wire', fromNode: 'b', fromPin: 'GPIO24', toNode: 'r', toPin: 'A' } as any;

describe('AI sees the board revision pins', () => {
  it('a wire to GPIO24 is accepted on a v1.4 board and refused on v1.5.2 and on the default', () => {
    expect(applyOperations(project('v1.4'), [wireOp]).results[0].ok).toBe(true);
    expect(applyOperations(project('v1.5.2'), [wireOp]).results[0].ok).toBe(false);
    expect(applyOperations(project(), [wireOp]).results[0].ok).toBe(false);
  });
  it('the project context lists GPIO24 for v1.4 only', () => {
    expect(projectContext(project('v1.4'))).toContain('GPIO24');
    expect(projectContext(project('v1.5.2'))).not.toContain('GPIO24');
    expect(projectContext(project())).not.toContain('GPIO24');
  });
  it('a custom board still wins over the catalog', () => {
    const p = project('v1.4');
    p.customBoards = [{ kind: 'esp32-p4', name: 'mine', shortName: 'mine', pins: [{ id: 'X1', label: 'X1', side: 'left', offset: 1, type: 'gpio' }] } as any];
    expect(applyOperations(p, [{ ...wireOp, fromPin: 'X1' }]).results[0].ok).toBe(true);
    expect(applyOperations(p, [wireOp]).results[0].ok).toBe(false);
  });
});
