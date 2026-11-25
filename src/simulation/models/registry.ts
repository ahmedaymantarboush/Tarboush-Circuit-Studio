/**
 * Kernel registry + solver capability manifest. Dropping a file into ./kernels that
 * exports `kernel` makes it available SDK-wide; part models come from src/parts/registry.ts.
 */
import type { KernelParams, ModelKernel, ParamSource } from './types';
import { evalExpr } from './expr';
import { resistorKernel, capacitorKernel, inductorKernel } from './kernels/passives';
import { diodeKernel, ledKernel, zenerKernel } from './kernels/junctions';
import { voltageSourceKernel } from './kernels/sources';

const kernels = new Map<string, ModelKernel>();
for (const k of [resistorKernel, capacitorKernel, inductorKernel, diodeKernel, ledKernel, zenerKernel, voltageSourceKernel]) {
  kernels.set(k.name, k);
}
const extra = import.meta.glob('./kernels/*.ts', { eager: true }) as Record<string, Record<string, unknown>>;
for (const mod of Object.values(extra)) {
  const k = mod.kernel as ModelKernel | undefined;
  if (k && k.name) kernels.set(k.name, k);
}

export function getKernel(name: string): ModelKernel | undefined {
  return kernels.get(name);
}
export function listKernels(): string[] {
  return [...kernels.keys()].sort();
}

/**
 * What the solver can honestly solve today (p0/component-sdk). The gate rejects part
 * models that need a missing capability. Flipped to true by the p0/solver-core branch.
 */
// Truthful per landed p0/solver-core work items; the validation gate uses these to
// allow or block accuracy claims on SDK parts.
export const SOLVER_CAPABILITIES = {
  trueVoltageSourceRows: true, // item A
  newtonRaphson: true, // item B
  shockleyJunctions: true, // item B
  inductorDynamics: true, // solver-core E: trapezoidal flux + LTE sub-stepping
  floatingGrounds: false, // item F pending
} as const;
export type SolverCapabilities = typeof SOLVER_CAPABILITIES;

/* --------------------------------------------------------- param resolution */

export function resolveParam(src: ParamSource | undefined, props: Record<string, unknown>, dflt: number): number {
  if (!src) return dflt;
  if ('const' in src) return src.const;
  if ('prop' in src) {
    const raw = Number(props[src.prop] ?? src.default ?? dflt);
    let v = Number.isFinite(raw) ? raw : (src.default ?? dflt);
    if (src.min !== undefined) v = Math.max(src.min, v);
    if (src.max !== undefined) v = Math.min(src.max, v);
    return v;
  }
  if ('expr' in src) {
    const vars: Record<string, number> = {};
    for (const [name, s] of Object.entries(src.vars ?? {})) {
      if (typeof s === 'number') vars[name] = s;
      else {
        const raw = Number(props[s.prop] ?? s.default);
        vars[name] = Number.isFinite(raw) ? raw : (s.default ?? 0);
      }
    }
    return evalExpr(src.expr, vars);
  }
  if (src.eq === 'ntc-beta') {
    const tK = Number(props[src.tempProp ?? 'temperatureC'] ?? 25) + 273.15;
    const r25 = Number(props[src.r25Prop ?? 'r25'] ?? 10000);
    const beta = Number(props[src.betaProp ?? 'beta'] ?? 3950);
    return r25 * Math.exp(beta * (1 / tK - 1 / 298.15));
  }
  if (src.eq === 'ldr-lux') {
    const lux = Math.max(1, Number(props[src.luxProp ?? 'lux'] ?? 400));
    return 500000 / Math.pow(lux, 0.75);
  }
  return dflt;
}

export function makeResolve(props: Record<string, unknown>) {
  return (params: KernelParams | undefined, key: string, dflt: number) =>
    resolveParam(params?.[key], props, dflt);
}
