import { describe, it } from 'vitest';
import { writeFileSync } from 'node:fs';
import { SimulationEngine } from '../simulation/simulationEngine';

function run(body: string, boardKind: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 6; i++) e.step(20);
  const raw = String(Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '');
  const out = raw.split(/\r?\n/).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.detail ?? x.summary)).join('|');
  return { raw, out, notices };
}

const CASES: Array<[string, string]> = [
  ['trailing_two_words', 'print("""a\nb""")  # comment trailing'],
  ['trailing_in_parens', 'print("""a\nb""" # trailing comment)'],
  ['bytes_p', 'print(b"ab")'],
  ['bytes_p_sq', 'print(b\'ab\')'],
  ['bytes_p_up', 'print(B"ab")'],
  ['raw_bytes_p', 'print(rb"a")'],
];

describe('probe8', () => { it('runs', () => {
  const res: Record<string, any> = {};
  for (const [n, src] of CASES) res[n] = run(src, 'esp32-s3');
  writeFileSync('/tmp/p8.json', JSON.stringify({ res, cases: CASES }, null, 1));
}); });
