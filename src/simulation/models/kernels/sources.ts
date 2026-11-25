import type { ModelKernel } from '../types';

/**
 * Voltage source: Norton form (V behind a small series resistance) because the solver
 * has no true voltage-source rows yet (known gap: golden it.fails 'fake 0.5 ohm').
 */
export const voltageSourceKernel: ModelKernel = {
  name: 'voltage-source',
  terminals: ['POS'],
  stamp(el, nodes, ctx, resolve) {
    if (nodes[0] <= 0) return;
    const v = resolve(el.params, 'voltage', 5);
    const g = 1 / 0.5;
    ctx.stampConductance(nodes[0], 0, 1 / g);
    ctx.stampCurrentSource(nodes[0], 0, v * g);
  },
};
