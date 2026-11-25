/**
 * SPICE-subset netlist -> structured subcircuit, executed through the SDK kernels.
 * Supported: .subckt/.ends with `params:`, elements R C V D, .model for D (Vf/Vj only;
 * other .model params are parsed but unused). L parses but its value is currently dropped
 * (inductor kernel is a placeholder until p0/solver-core item E). I, E and G are collected
 * into `unsupported` so the gate can reject them honestly, as is everything else.
 */
import { parseSpiceNumber } from './expr';
import type { SubcircuitElement, KernelParams, ParamSource } from './types';
import type { SubcircuitElectrical } from '../../parts/sdk';

export interface ParsedSubckt {
  model: SubcircuitElectrical;
  paramDefaults: Record<string, number>;
  unsupported: string[];
}

const SUPPORTED = new Set(['R', 'C', 'L', 'V', 'I', 'D', 'E', 'G']);

/**
 * Element values become ParamSources: bare identifiers and brace expressions stay
 * prop-bound (evaluated per instance per frame), only literal numbers become const.
 */
function sourceOf(tok: string, paramDefaults: Record<string, number>): ParamSource {
  const t = tok.trim();
  if (t.startsWith('{') && t.endsWith('}')) {
    const vars: Record<string, { prop: string; default: number }> = {};
    for (const [name, d] of Object.entries(paramDefaults)) vars[name] = { prop: name, default: d };
    return { expr: t.slice(1, -1), vars };
  }
  if (/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(t)) {
    if (!Object.hasOwn(paramDefaults, t)) throw new Error(`unknown parameter "${t}"`);
    return { prop: t, default: paramDefaults[t] };
  }
  return { const: parseSpiceNumber(t) };
}

/**
 * Parse a .subckt netlist. `props` override subckt param defaults per component instance.
 * Throws with a readable message on malformed input; unsupported element types are collected.
 */
export function parseSubckt(netlist: string, pinOrder: string[], _props?: Record<string, unknown>): ParsedSubckt {
  const lines = netlist.split(/\r?\n/).map((l) => l.replace(/;.*/, '').trim()).filter(Boolean);
  const unsupported: string[] = [];
  const paramDefaults: Record<string, number> = {};

  const subcktLine = lines.find((l) => /^\.subckt\b/i.test(l));
  if (!subcktLine) throw new Error('netlist has no .subckt line');
  if (!lines.some((l) => /^\.ends\b/i.test(l))) throw new Error('netlist has no .ends');
  const head = subcktLine.split(/\s+/);
  const extNodes = head.slice(2).join(' ');
  const paramsMatch = /params:\s*(.+)$/i.exec(extNodes);
  if (paramsMatch) {
    for (const kv of paramsMatch[1].trim().split(/\s+/)) {
      const [k, v] = kv.split('=');
      if (k && v !== undefined) paramDefaults[k] = parseSpiceNumber(v);
    }
  }
  const models: Record<string, Record<string, number>> = {};
  const internalNodes = new Set<string>();
  const elements: SubcircuitElement[] = [];
  let n = 0;

  for (const line of lines) {
    if (/^\./i.test(line)) {
      const dm = /^\.model\s+(\S+)\s+D\b(.*)$/i.exec(line);
      if (dm) {
        const params: Record<string, number> = {};
        const inner = /\(([^)]*)\)/.exec(dm[2])?.[1] ?? dm[2];
        for (const mm of inner.matchAll(/([a-zA-Z]+)\s*=\s*(\{[^}]*\}|\S+)/g)) {
          const src = sourceOf(mm[2], paramDefaults);
          if ('expr' in src) throw new Error(`.model param "${mm[1]}" may not be a brace expression (use a number or a params: name)`);
          if (!('const' in src) && !('prop' in src)) throw new Error(`.model param "${mm[1]}" has an unsupported value source`);
          params[mm[1].toLowerCase()] = 'const' in src ? src.const : (src.default ?? 0);
        }
        models[dm[1]] = params;
      }
      continue;
    }
    const toks = line.split(/\s+/);
    const name = toks[0];
    const letter = name[0].toUpperCase();
    if (!SUPPORTED.has(letter)) { unsupported.push(name); continue; }
    const id = name;
    n++;
    void n;
    const el = (kernel: string, nodes: string[], params: KernelParams) => {
      elements.push({ id, kernel, nodes, params });
      for (const nd of nodes) internalNodes.add(nd);
    };
    switch (letter) {
      case 'R': el('resistor', [toks[1], toks[2]], { resistance: sourceOf(toks[3], paramDefaults) }); break;
      case 'C': el('capacitor', [toks[1], toks[2]], { capacitance: sourceOf(toks[3], paramDefaults) }); break;
      case 'L': el('inductor', [toks[1], toks[2]], {}); break;
      case 'V': {
        const v = toks[3]?.toUpperCase() === 'DC' ? toks[4] : toks[3];
        el('voltage-source', [toks[1]], { voltage: sourceOf(v, paramDefaults) });
        break;
      }
      case 'I': unsupported.push(`${name} (current sources between arbitrary nodes not yet supported)`); break;
      case 'D': {
        const mp = models[toks[3]] ?? {};
        el('diode-pwl', [toks[1], toks[2]], {
          forwardVoltage: { const: mp.vf ?? mp.vj ?? 0.7 },
        });
        break;
      }
      case 'E': { // VCVS: out+ out- in+ in- gain -> vccs pair is not exact; mark unsupported for now
        unsupported.push(`${name} (VCVS E not yet supported by the solver)`);
        break;
      }
      case 'G': unsupported.push(`${name} (VCCS G not yet supported by the solver)`); break;
    }
  }

  // pinOrder maps external pins (positions in .subckt node list) to internal node names used by elements.
  const headNodes = subcktLine.split(/\s+/).slice(2).filter((t) => !/^params:/i.test(t));
  const paramIdx = headNodes.findIndex((t) => /=/i.test(t));
  const nodeNames = (paramIdx >= 0 ? headNodes.slice(0, paramIdx) : headNodes);
  const pinMap: Record<string, string> = {};
  pinOrder.forEach((pin, i) => {
    if (nodeNames[i]) pinMap[pin] = nodeNames[i];
  });

  return {
    model: { type: 'subcircuit', nodes: [...internalNodes], elements, pinMap },
    paramDefaults,
    unsupported,
  };
}
