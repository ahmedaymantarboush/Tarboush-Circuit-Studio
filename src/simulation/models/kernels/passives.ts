import type { ModelKernel } from '../types';

/** Ideal resistor: G = 1/R between its two terminals. Matches legacy behavior (min 0.05 ohm). */
export const resistorKernel: ModelKernel = {
  name: 'resistor',
  terminals: ['A', 'B'],
  stamp(el, nodes, ctx, resolve) {
    const r = Math.max(0.05, resolve(el.params, 'resistance', 220));
    ctx.stampConductance(nodes[0], nodes[1], r);
  },
};

/**
 * Capacitor: backward-Euler companion model (conductance C/dt + history current source).
 * First-order accurate; timestep is the solver frame. State lives in solver memory, keyed by element id.
 */
export const capacitorKernel: ModelKernel = {
  name: 'capacitor',
  terminals: ['A', 'B'],
  stamp(el, nodes, ctx, resolve) {
    const c = Math.max(1e-9, resolve(el.params, 'capacitance', 10e-6));
    const geq = Math.min(1, c / Math.max(0.001, ctx.dt));
    const prev = ctx.state[el.id] ?? 0;
    ctx.stampConductance(nodes[0], nodes[1], 1 / Math.max(1e-7, geq));
    ctx.stampCurrentSource(nodes[0], nodes[1], geq * prev);
  },
  telemetry(el, nodes, ctx) {
    return { voltage: ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]] };
  },
};

/**
 * Inductor: SOLVER GAP - stamped as its small ESR only, no flux dynamics yet.
 * Claimed accuracy for parts using it must stay 'ideal' until the solver-core branch lands.
 */
export const inductorKernel: ModelKernel = {
  name: 'inductor',
  terminals: ['A', 'B'],
  stamp(el, nodes, ctx, resolve) {
    ctx.stampConductance(nodes[0], nodes[1], Math.max(0.05, resolve(el.params, 'esr', 0.25)));
  },
};
