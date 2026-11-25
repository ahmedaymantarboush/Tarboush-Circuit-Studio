/**
 * Gate-side validation of a part's electrical block (Simulation team). Called from
 * validatePartModule in src/parts/sdk.ts; runs in unit tests, which are a gate step.
 */
import type { PartDefinition } from '../../parts/partSchema';
import type { PartElectrical } from '../../parts/sdk';
import { getKernel, SOLVER_CAPABILITIES } from './registry';
import { parseSubckt } from './netlist';

export interface ElectricalValidationError {
  code: 'unknown-kernel' | 'unknown-pin' | 'unknown-node' | 'terminal-count' | 'bad-netlist' | 'unsupported-element' | 'capability';
  message: string;
}

export function validateElectrical(part: PartDefinition, e: PartElectrical): ElectricalValidationError[] {
  const errs: ElectricalValidationError[] = [];
  const err = (code: ElectricalValidationError['code'], message: string) => errs.push({ code, message });
  const pinIds = new Set(part.geometry.pins.map((p) => p.id));

  const checkKernel = (kernel: string, terminals: string[] | number, where: string) => {
    const k = getKernel(kernel);
    if (!k) { err('unknown-kernel', `${where}: unknown kernel "${kernel}" (known: see listKernels())`); return; }
    if (typeof terminals === 'number') {
      if (terminals !== k.terminals.length) err('terminal-count', `${where}: kernel "${kernel}" takes ${k.terminals.length} nodes`);
    }
  };

  if (e.type === 'primitive') {
    const k = getKernel(e.kernel);
    if (!k) err('unknown-kernel', `primitive: unknown kernel "${e.kernel}"`);
    if (k) for (const t of k.terminals) if (!pinIds.has(t)) err('unknown-pin', `kernel "${k.name}" terminal "${t}" is not a pin of ${part.kind}`);
    if (e.kernel === 'inductor' && !SOLVER_CAPABILITIES.inductorDynamics && part.accuracy === 'vendor-model') {
      err('capability', 'inductor has no dynamics yet; vendor-model is blocked until p0/solver-core');
    }
    if (/pwl/.test(e.kernel) && !SOLVER_CAPABILITIES.shockleyJunctions && part.accuracy === 'vendor-model') {
      err('capability', `kernel "${e.kernel}" is piecewise-linear; vendor-model needs Shockley + Newton (p0/solver-core)`);
    }
  }

  if (e.type === 'subcircuit') {
    const nodes = new Set(e.nodes);
    for (const [pin, node] of Object.entries(e.pinMap)) {
      if (!pinIds.has(pin)) err('unknown-pin', `pinMap key "${pin}" is not a pin of ${part.kind}`);
      if (!nodes.has(node)) err('unknown-node', `pinMap "${pin}" -> unknown internal node "${node}"`);
    }
    for (const el of e.elements) {
      checkKernel(el.kernel, el.nodes.length, `element "${el.id}"`);
      for (const n of el.nodes) if (!nodes.has(n)) err('unknown-node', `element "${el.id}": unknown internal node "${n}"`);
    }
  }

  if (e.type === 'spice') {
    try {
      const parsed = parseSubckt(e.netlist, e.pinOrder, {});
      for (const u of parsed.unsupported) err('unsupported-element', `${part.kind}: ${u}`);
      for (const el of parsed.model.elements) checkKernel(el.kernel, el.nodes.length, `netlist element "${el.id}"`);
    } catch (ex) {
      err('bad-netlist', `${part.kind}: ${(ex as Error).message}`);
    }
  }

  if (e.type === 'behavioral' && part.accuracy === 'vendor-model') {
    err('capability', 'behavioral parts cannot claim vendor-model (no vendor model executes); use generic-model or ideal');
  }
  return errs;
}
