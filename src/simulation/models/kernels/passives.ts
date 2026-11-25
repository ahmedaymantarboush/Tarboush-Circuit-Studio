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
 * Capacitor: trapezoidal companion model (conductance 2C/h in parallel with the
 * history current geq*v_prev + i_prev; charge integration, ngspice ch. 9).
 * The first step after a breakpoint (no committed current) uses backward Euler
 * (order 1) and commits its current for the next step. Open at the DC operating point.
 */
export const capacitorKernel: ModelKernel = {
  name: 'capacitor',
  terminals: ['A', 'B'],
  stamp(el, nodes, ctx, resolve) {
    if (ctx.dcOp) return;
    const c = Math.max(1e-9, resolve(el.params, 'capacitance', 10e-6));
    const h = Math.max(1e-6, ctx.dt);
    const prev = ctx.state[el.id] ?? 0;
    const iPrev = ctx.capCurrents[el.id];
    const geq = iPrev === undefined ? Math.min(1, c / h) : Math.min(1, (2 * c) / h);
    ctx.stampConductance(nodes[0], nodes[1], 1 / Math.max(1e-7, geq));
    ctx.stampCurrentSource(nodes[0], nodes[1], iPrev === undefined ? geq * prev : geq * prev + iPrev);
  },
  commit(el, nodes, ctx, resolve) {
    const c = Math.max(1e-9, resolve(el.params, 'capacitance', 10e-6));
    const vNew = ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]];
    if (ctx.dcOp) {
      ctx.state[el.id] = vNew;
      ctx.capCurrents[el.id] = 0; // no displacement current at the operating point
      return;
    }
    const h = Math.max(1e-6, ctx.dt);
    const vPrev = ctx.state[el.id] ?? 0;
    const iPrev = ctx.capCurrents[el.id];
    ctx.capCurrents[el.id] =
      iPrev === undefined ? Math.min(1, c / h) * (vNew - vPrev) : Math.min(1, (2 * c) / h) * (vNew - vPrev) - iPrev;
    ctx.state[el.id] = vNew;
  },
  telemetry(el, nodes, ctx) {
    return { voltage: ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]] };
  },
};

/**
 * Inductor: real flux with trapezoidal integration (i = i_prev + h/2L*(v + v_prev)):
 * conductance geq = h/2L in parallel with the history current i_prev + geq*v_prev.
 * The first step after a breakpoint uses backward Euler (geq = h/L, no history).
 * At the DC operating point it is a small source resistance (inductor as short).
 */
export const inductorKernel: ModelKernel = {
  name: 'inductor',
  terminals: ['A', 'B'],
  stamp(el, nodes, ctx, resolve) {
    const esr = Math.max(0.05, resolve(el.params, 'esr', 0.25));
    if (ctx.dcOp) {
      ctx.stampConductance(nodes[0], nodes[1], esr);
      return;
    }
    const lHenry = Math.max(1e-9, resolve(el.params, 'inductance', 100e-3));
    const h = Math.max(1e-6, ctx.dt);
    const iPrev = ctx.indCurrents[el.id];
    const vPrev = ctx.indVoltages[el.id] ?? 0;
    const geq = Math.max(1e-9, iPrev === undefined ? h / lHenry : h / (2 * lHenry));
    ctx.stampConductance(nodes[0], nodes[1], 1 / geq);
    if (iPrev !== undefined) ctx.stampCurrentSource(nodes[1], nodes[0], iPrev + geq * vPrev);
  },
  commit(el, nodes, ctx, resolve) {
    const vNew = ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]];
    if (ctx.dcOp) {
      ctx.indCurrents[el.id] = vNew / Math.max(0.05, resolve(el.params, 'esr', 0.25));
      ctx.indVoltages[el.id] = 0;
      return;
    }
    const lHenry = Math.max(1e-9, resolve(el.params, 'inductance', 100e-3));
    const h = Math.max(1e-6, ctx.dt);
    const iPrev = ctx.indCurrents[el.id];
    const vPrev = ctx.indVoltages[el.id] ?? 0;
    ctx.indCurrents[el.id] =
      iPrev === undefined ? (h / lHenry) * vNew : iPrev + (h / (2 * lHenry)) * (vNew + vPrev);
    ctx.indVoltages[el.id] = vNew;
  },
};
