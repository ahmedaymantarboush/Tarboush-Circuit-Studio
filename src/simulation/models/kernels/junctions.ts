import type { ModelKernel } from '../types';

/**
 * Piecewise-linear junction (diode/LED): on -> slope resistor + Vf offset source, off -> big resistor.
 * This mirrors the legacy solver exactly. A true Shockley + Newton loop is a solver-core gap
 * (see golden it.fails tests); parts must not claim 'vendor-model' on this kernel.
 */
function pwlStamp(vf: number, rOn: number, rOff: number, threshold: number) {
  return (nodes: number[], ctx: import('../types').StampContext) => {
    const vDiff = ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]];
    if (ctx.iter === 0 || vDiff >= vf * threshold) {
      ctx.stampConductance(nodes[0], nodes[1], rOn);
      ctx.stampCurrentSource(nodes[0], nodes[1], vf / rOn);
    } else {
      ctx.stampConductance(nodes[0], nodes[1], rOff);
    }
  };
}

export const diodeKernel: ModelKernel = {
  name: 'diode-pwl',
  terminals: ['A', 'K'],
  stamp(el, nodes, ctx, resolve) {
    pwlStamp(resolve(el.params, 'forwardVoltage', 0.7), 8, 2e6, 0.8)(nodes, ctx);
  },
};

export const ledKernel: ModelKernel = {
  name: 'led-pwl',
  terminals: ['A', 'K'],
  stamp(el, nodes, ctx, resolve) {
    pwlStamp(resolve(el.params, 'forwardVoltage', 2.0), 15, 1e6, 0.85)(nodes, ctx);
  },
  telemetry(el, nodes, ctx, resolve) {
    const vf = resolve(el.params, 'forwardVoltage', 2.0);
    const v = ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]];
    const currentMa = v > vf * 0.85 ? Math.max(0, ((v - vf) / 15) * 1000) : 0;
    return { currentMa: Number(currentMa.toFixed(2)), lit: currentMa / 15 > 0.05 };
  },
};

export const zenerKernel: ModelKernel = {
  name: 'zener-pwl',
  terminals: ['A', 'K'],
  stamp(el, nodes, ctx, resolve) {
    const vf = resolve(el.params, 'forwardVoltage', 0.7);
    const vz = resolve(el.params, 'zenerVoltage', 5.1);
    const vDiff = ctx.nodeV[nodes[0]] - ctx.nodeV[nodes[1]];
    if (ctx.iter === 0 || vDiff >= vf * 0.8) {
      ctx.stampConductance(nodes[0], nodes[1], 8);
      ctx.stampCurrentSource(nodes[0], nodes[1], vf / 8);
    } else if (-vDiff >= vz) {
      ctx.stampConductance(nodes[0], nodes[1], 10);
      ctx.stampCurrentSource(nodes[1], nodes[0], vz / 10);
    } else {
      ctx.stampConductance(nodes[0], nodes[1], 2e6);
    }
  },
};
