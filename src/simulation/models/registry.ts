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
    return ntcBetaResistance(Number(props[src.tempProp ?? 'temperatureC'] ?? 25), Number(props[src.r25Prop ?? 'r25'] ?? 10000), Number(props[src.betaProp ?? 'beta'] ?? 3950));
  }
  if (src.eq === 'ldr-lux') {
    return ldrResistance(Number(props[src.luxProp ?? 'lux'] ?? 400), Number(props.ldrR10Ohm ?? LDR_R10_OHM), Number(props.ldrGamma ?? LDR_GAMMA));
  }
  return dflt;
}

/** NTC beta equation R(T) = R25 x exp(B x (1/T - 1/298.15)), T in kelvin. One copy for the solver and the model kernel. */
export function ntcBetaResistance(tempC: number, r25: number, beta: number): number {
  return r25 * Math.exp(beta * (1 / (tempC + 273.15) - 1 / 298.15));
}

/** GL5528 CdS cell (SparkFun SEN-09088 sheet): R10 8 to 20 kohm at 10 lux (midpoint 14 kohm assumed), gamma 0.7 between 10 and 100 lux, dark resistance 1.0 Mohm min (used as the ceiling and the 0 lux value). */
export const LDR_R10_OHM = 14000;
export const LDR_GAMMA = 0.7;
export const LDR_DARK_OHM = 1e6;
export function ldrResistance(lux: number, r10: number, gamma: number): number {
  if (!(lux > 0)) return LDR_DARK_OHM;
  return Math.min(LDR_DARK_OHM, r10 * Math.pow(10 / lux, gamma));
}

export function makeResolve(props: Record<string, unknown>) {
  return (params: KernelParams | undefined, key: string, dflt: number) =>
    resolveParam(params?.[key], props, dflt);
}
