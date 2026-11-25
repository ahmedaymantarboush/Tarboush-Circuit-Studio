/**
 * Component SDK - electrical model contract (Simulation team).
 * Part-facing spec types (primitive/subcircuit/...) live in src/parts/sdk.ts;
 * this file holds the kernel-side machinery the solver uses to execute them.
 */

/** Where a kernel parameter value comes from. Declarative only; no arbitrary code. */
export type ParamSource =
  | { const: number }
  | { prop: string; min?: number; max?: number; default?: number }
  | { eq: 'ntc-beta'; r25Prop?: string; betaProp?: string; tempProp?: string }
  | { eq: 'ldr-lux'; luxProp?: string }
  | { expr: string; vars?: Record<string, { prop: string; default?: number } | number> };

export type KernelParams = Record<string, ParamSource>;

export interface SubcircuitElement {
  id: string;
  kernel: string;
  nodes: string[];
  params?: KernelParams;
}

/** Helpers the solver gives a model. Models never touch the matrix. */
export interface StampContext {
  pinNode(pinId: string): number;
  nodeV: readonly number[];
  dt: number;
  simTime: number;
  props: Record<string, unknown>;
  iter: number;
  state: Record<string, number>;
  /** Trapezoidal capacitor branch currents (A); written by commit. */
  capCurrents: Record<string, number>;
  /** Inductor flux state: branch currents (A) and terminal voltages (V). */
  indCurrents: Record<string, number>;
  indVoltages: Record<string, number>;
  /** DC operating point analysis: capacitors open, inductors at source resistance. */
  dcOp: boolean;
  stampConductance(n1: number, n2: number, ohms: number): void;
  stampCurrentSource(nPos: number, nNeg: number, amps: number): void;
}

/** A model kernel: reusable physics the SDK exposes to part authors. */
export interface ModelKernel {
  name: string;
  terminals: string[];
  stamp(
    el: { id: string; params: KernelParams },
    nodes: number[],
    ctx: StampContext,
    resolve: (p: KernelParams | undefined, key: string, d: number) => number
  ): void;
  telemetry?(
    el: { id: string; params: KernelParams },
    nodes: number[],
    ctx: StampContext,
    resolve: (p: KernelParams | undefined, key: string, d: number) => number
  ): Record<string, unknown>;
  /**
   * Advance reactive state after an accepted step (trapezoidal history).
   * Without this hook the host only writes back terminal voltage for capacitors.
   */
  commit?(
    el: { id: string; params: KernelParams },
    nodes: number[],
    ctx: StampContext,
    resolve: (p: KernelParams | undefined, key: string, d: number) => number
  ): void;
}
