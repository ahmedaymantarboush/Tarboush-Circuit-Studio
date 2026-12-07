// The false-notice rule: a notice may report what the simulator did, and may say the result may differ from python3, but it may
// only name a cause the emitting site has actually checked.
// The libcFail wrapper appends one sentence to every runtime notice (188 call sites, 170 unique messages). It used to say
// "The code is not wrong for real hardware." - a claim the wrapper cannot make, because it does not know whether the program is
// valid MicroPython. Measured false on `print(range())` (nothing was called; the arguments were wrong), on `len([0] * n.bit_length())`
// (python3 prints 2), on `[1] * n.real` and on `len([0] * s.count('a'))`, where the program is valid and the simulator failed.
// The wrapper now reports what it did and says the result may differ, which is what it can know.
// Red on the parent 76e5f5ba: the three cases below assert the new sentence and fail there, because the old one is emitted.
// Accuracy label: generic-model. Windows, macOS and real hardware: UNVERIFIED.
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 8; i++) e.step(20);
  const out = ((e.getSerialLogs().b ?? '') as string).split(/\r?\n/).filter((l) => l !== '');
  const notes = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? ''));
  return { out, notes };
}

describe('a runtime notice claims only what the site checked', () => {
  it('print(range()) does not claim the code is right for real hardware', () => {
    const { notes } = run("print('a')\nprint(range())\nprint('b')"); // python3: TypeError, range expected at least 1 argument
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
    expect(notes.join(' | ')).toContain('may differ from python3');
  });

  it('len([0] * n.bit_length()) does not claim the code is right for real hardware', () => {
    const { notes } = run('n = 3\nprint(len([0] * n.bit_length()))'); // python3: 2
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
  });

  it('[1] * n.real does not claim the code is right for real hardware', () => {
    const { notes } = run('n = 2\nprint([1] * n.real)'); // python3: [1, 1]
    expect(notes.join(' | ')).not.toContain('not wrong for real hardware');
  });
});
