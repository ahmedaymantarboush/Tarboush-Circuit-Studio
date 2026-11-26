/**
 * Host: executes a part's registered electrical model inside the solver frame.
 * spiceSolver builds a HostEnv per component and calls these; the legacy behavior
 * switch stays as fallback for unmigrated catalog parts.
 *
 * Behavioral parts use the lead's BehaviorContext (props, readPin, drivePin, now);
 * instances are created lazily and kept in solver memory so they survive frames.
 */
import type { PartElectrical, PartBehavior } from '../../parts/sdk';
import { getRegisteredBehavior } from '../../parts/registry';
import { getKernel, makeResolve } from './registry';
import { parseSubckt, type ParsedSubckt } from './netlist';
import type { StampContext, KernelParams } from './types';

export interface HostEnv {
  compId: string;
  /** Part kind (behavior modules are registered per kind). */
  kind: string;
  props: Record<string, unknown>;
  iter: number;
  dt: number;
  simTime: number;
  nodeV: readonly number[];
  pinNode(pinId: string): number;
  internalNode(name: string): number;
  stampConductance(n1: number, n2: number, ohms: number): void;
  stampCurrentSource(nPos: number, nNeg: number, amps: number): void;
  state: Record<string, number>;
  /** Trapezoidal capacitor branch currents (A), written by kernel commit. */
  capCurrents: Record<string, number>;
  /** Inductor flux state: branch currents (A) and terminal voltages (V). */
  indCurrents: Record<string, number>;
  indVoltages: Record<string, number>;
  /** DC operating point: capacitors open, inductors at source resistance. */
  dcOp: boolean;
  /** Lazily-created behavioral instances, owned by solver memory. */
  behaviors: Record<string, PartBehavior>;
  /** Power probe: behavioural (user code) parts are neither created nor stepped, so a probe has no side effects. */
  probe?: boolean;
}

function makeCtx(env: HostEnv): StampContext {
  return {
    pinNode: (p) => env.pinNode(p),
    nodeV: env.nodeV,
    dt: env.dt,
    simTime: env.simTime,
    props: env.props,
    iter: env.iter,
    state: env.state,
    capCurrents: env.capCurrents,
    indCurrents: env.indCurrents,
    indVoltages: env.indVoltages,
    dcOp: env.dcOp,
    stampConductance: env.stampConductance,
    stampCurrentSource: env.stampCurrentSource,
  };
}

/** Cache parsed subckt netlists per part kind (parse once, execute every frame). */
const subcktCache = new Map<string, ParsedSubckt>();
function asSubcircuit(spec: PartElectrical, kind: string) {
  if (spec.type === 'subcircuit') return spec;
  if (spec.type === 'spice') {
    let p = subcktCache.get(kind);
    if (!p) {
      p = parseSubckt(spec.netlist, spec.pinOrder);
      subcktCache.set(kind, p);
    }
    return p.model;
  }
  return null;
}

/** True when the model stamps a reactive kernel (capacitor/inductor): drives adaptive sub-stepping. */
export function sdkUsesReactive(spec: PartElectrical, kind: string): boolean {
  const REACTIVE = new Set(['capacitor', 'inductor']);
  if (spec.type === 'primitive') return REACTIVE.has(spec.kernel);
  if (spec.type === 'subcircuit' || spec.type === 'spice') {
    try {
      const model = asSubcircuit(spec, kind);
      return !!model && model.elements.some((el) => REACTIVE.has(el.kernel));
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * DC-conduction topology for floating-subnet detection: terminal groups that conduct
 * at DC (capacitors are open), and terminals of kernels we do not classify, which the
 * solver treats as safe so the check can never produce a false fault.
 * Nodes are reported as pin ids or internal node names for the solver to resolve.
 */
export function sdkDcTopology(
  spec: PartElectrical,
  kind: string
): { conducts: { pin?: string; internal?: string }[][]; safe: { pin?: string; internal?: string }[] } {
  const CONDUCTIVE = new Set(['resistor', 'inductor', 'diode-pwl', 'led-pwl', 'zener-pwl']);
  const conducts: { pin?: string; internal?: string }[][] = [];
  const safe: { pin?: string; internal?: string }[] = [];
  const visit = (kernel: string, nodeNames: string[], pinMap: Record<string, string>) => {
    const resolve = (name: string) => {
      const pinId = Object.keys(pinMap).find((p) => pinMap[p] === name);
      return pinId ? { pin: pinId } : { internal: name };
    };
    if (kernel === 'capacitor') return;
    if (CONDUCTIVE.has(kernel)) conducts.push(nodeNames.map(resolve));
    else safe.push(...nodeNames.map(resolve));
  };
  if (spec.type === 'primitive') {
    const k = getKernel(spec.kernel);
    visit(spec.kernel, k?.terminals ?? [], {});
  } else if (spec.type === 'subcircuit' || spec.type === 'spice') {
    try {
      const model = asSubcircuit(spec, kind) as { elements: { kernel: string; nodes: string[] }[]; pinMap: Record<string, string> } | null;
      for (const el of model?.elements ?? []) visit(el.kernel, el.nodes, model?.pinMap ?? {});
    } catch {
      /* unparseable netlist: nothing to mark */
    }
  }
  return { conducts, safe };
}

/** Internal node names a model needs in the matrix (for solver pre-registration). */
export function sdkInternalNodes(spec: PartElectrical, kind: string): string[] {
  if (spec.type === 'subcircuit') return spec.nodes;
  if (spec.type === 'spice') {
    try {
      return asSubcircuit(spec, kind)?.nodes ?? [];
    } catch {
      return [];
    }
  }
  return [];
}
/** Test hook: per-instance prop overrides of subckt params need a reparse. */
export function clearSubcktCache(): void {
  subcktCache.clear();
}

function subcircuitNodes(model: { nodes: string[]; pinMap: Record<string, string> }, env: HostEnv): Map<string, number> {
  const nodeIdx = new Map<string, number>();
  for (const name of model.nodes) {
    const pin = Object.keys(model.pinMap).find((p) => model.pinMap[p] === name);
    nodeIdx.set(name, pin ? env.pinNode(pin) : env.internalNode(name));
  }
  return nodeIdx;
}

function stampSubcircuit(model: { nodes: string[]; elements: { id: string; kernel: string; nodes: string[]; params?: Record<string, never> }[] }, env: HostEnv): void {
  const ctx = makeCtx(env);
  const resolve = makeResolve(env.props);
  const nodeIdx = subcircuitNodes(model as never, env);
  for (const el of model.elements) {
    const k = getKernel(el.kernel);
    if (!k) continue;
    k.stamp({ id: `${env.compId}$${el.id}`, params: el.params ?? {} }, el.nodes.map((n: string) => nodeIdx.get(n) ?? 0), ctx, resolve);
  }
}

export function stampSdkModel(spec: PartElectrical, env: HostEnv): void {
  if (spec.type === 'primitive') {
    const k = getKernel(spec.kernel);
    if (!k) return;
    k.stamp({ id: env.compId, params: spec.params ?? {} }, k.terminals.map((t) => env.pinNode(t)), makeCtx(env), makeResolve(env.props));
  } else if (spec.type === 'subcircuit' || spec.type === 'spice') {
    const model = asSubcircuit(spec, env.kind);
    if (model) stampSubcircuit(model as never, env);
  } else if (spec.type === 'behavioral') {
    stepBehavior(spec, env);
  }
}

/**
 * Behavior-module override map. Tests and non-folder hosts can register a module
 * directly; folder parts come from the parts registry (src/parts/<kind>/behavior.ts).
 */
const behaviorOverrides = new Map<string, import('../../parts/sdk').BehaviorModule>();
export function registerBehaviorModule(kind: string, mod: import('../../parts/sdk').BehaviorModule): void {
  behaviorOverrides.set(kind, mod);
}

/** Behavioral bridge: the SDK BehaviorContext over the solver's stamps.
 * step() runs every outer iteration because the matrix is rebuilt each pass;
 * behavior code must be deterministic within a frame (use ctx.now to detect new frames). */
function stepBehavior(spec: Extract<PartElectrical, { type: 'behavioral' }>, env: HostEnv): void {
  void spec;
  if (env.probe) return;
  const mod = behaviorOverrides.get(env.kind) ?? getRegisteredBehavior(env.kind);
  if (!mod) return;
  let inst = env.behaviors[env.compId];
  if (!inst) {
    inst = mod.create(env.props);
    env.behaviors[env.compId] = inst;
  }
  inst.step({
    props: env.props,
    now: env.simTime,
    readPin: (pinId: string) => env.nodeV[env.pinNode(pinId)] ?? 0,
    drivePin: (pinId: string, volts: number, ohms = 0.5) => {
      const n = env.pinNode(pinId);
      if (n <= 0) return;
      const r = Math.max(0.05, ohms);
      env.stampConductance(n, 0, r);
      env.stampCurrentSource(n, 0, volts / r);
    },
  });
}

export function sdkTelemetry(spec: PartElectrical, env: HostEnv): Record<string, unknown> {
  const ctx = makeCtx(env);
  const resolve = makeResolve(env.props);
  if (spec.type === 'primitive') {
    const k = getKernel(spec.kernel);
    if (!k?.telemetry) return {};
    return k.telemetry({ id: env.compId, params: spec.params ?? {} }, k.terminals.map((t) => env.pinNode(t)), ctx, resolve);
  }
  if (spec.type === 'subcircuit' || spec.type === 'spice') {
    const model = asSubcircuit(spec, env.kind);
    if (!model) return {};
    const out: Record<string, unknown> = {};
    const nodeIdx = subcircuitNodes(model as never, env);
    for (const el of model.elements) {
      const k = getKernel(el.kernel);
      if (k?.telemetry) Object.assign(out, k.telemetry({ id: `${env.compId}$${el.id}`, params: el.params ?? {} }, el.nodes.map((n: string) => nodeIdx.get(n) ?? 0), ctx, resolve));
    }
    return out;
  }
  return {};
}

/** Kernels with history (capacitor/inductor): advance trapezoidal state after an accepted step. */
export function sdkCommitState(spec: PartElectrical, env: HostEnv): void {
  const ctx = makeCtx(env);
  const resolve = makeResolve(env.props);
  const commit = (kernel: string, elId: string, params: KernelParams, nodes: number[]) => {
    const k = getKernel(kernel);
    if (k?.commit) {
      k.commit({ id: elId, params }, nodes, ctx, resolve);
    } else if (kernel === 'capacitor') {
      env.state[elId] = env.nodeV[nodes[0]] - env.nodeV[nodes[1]];
    }
  };
  if (spec.type === 'primitive') {
    commit(spec.kernel, env.compId, (spec.params ?? {}) as KernelParams, getKernel(spec.kernel)?.terminals.map((t) => env.pinNode(t)) ?? []);
  } else if (spec.type === 'subcircuit' || spec.type === 'spice') {
    const model = asSubcircuit(spec, env.kind);
    if (!model) return;
    const nodeIdx = subcircuitNodes(model as never, env);
    for (const el of model.elements) commit(el.kernel, `${env.compId}$${el.id}`, el.params ?? {}, el.nodes.map((n: string) => nodeIdx.get(n) ?? 0));
  }
}
