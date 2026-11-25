import { solveCircuitElectricalNetwork, createSpiceMemory } from '../../simulation/spiceSolver';
import type { TcsProject } from '../../types/circuit';

type Pin = [string, string];
export const wire = (id: string, a: Pin, b: Pin) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });

/** Build a board-less project from components and wires. */
export function circuit(components: Array<{ id: string; kind: string; props?: Record<string, unknown> }>, wires: ReturnType<typeof wire>[]): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'golden', boards: [], fileGroups: {}, activeBoardId: '',
    components: components.map((c) => ({ ...c, x: 0, y: 0 })), wires,
  } as unknown as TcsProject;
}

/** Run the solver for `steps` frames of `dt` seconds and return the last telemetry plus a per-frame trace. */
export function run(project: TcsProject, steps = 1, dt = 0.02) {
  const mem = createSpiceMemory();
  let tel = solveCircuitElectricalNetwork(project, {}, mem, dt, [], []);
  const trace = [tel];
  for (let i = 1; i < steps; i++) { tel = solveCircuitElectricalNetwork(project, {}, mem, dt, [], []); trace.push(tel); }
  return { tel, trace };
}

/** Relative-or-absolute closeness. Golden values come from closed-form maths, not from the simulator's own output. */
export function near(actual: number, expected: number, relTol: number, absTol = 0.01) {
  return Math.abs(actual - expected) <= Math.max(absTol, Math.abs(expected) * relTol);
}
