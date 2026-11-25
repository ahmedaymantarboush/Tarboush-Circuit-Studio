// Simulation team: SDK electrical model machinery (expr, netlist, kernels, validation).
import { describe, expect, it } from 'vitest';
import { evalExpr, parseSpiceNumber } from '../simulation/models/expr';
import { parseSubckt } from '../simulation/models/netlist';
import { getKernel, listKernels, resolveParam, SOLVER_CAPABILITIES } from '../simulation/models/registry';
import { validateElectrical } from '../simulation/models/validate';
import type { PartDefinition } from '../parts/partSchema';

describe('sdk expr evaluator', () => {
  it('evaluates arithmetic and whitelisted functions', () => {
    expect(evalExpr('1+2*3', {})).toBe(7);
    expect(evalExpr('(1+2)*3', {})).toBe(9);
    expect(evalExpr('2^10', {})).toBe(1024);
    expect(evalExpr('exp(0)', {})).toBe(1);
    expect(evalExpr('r25*exp(beta*(1/(tempC+273.15)-1/298.15))', { r25: 10000, beta: 3950, tempC: 25 })).toBeCloseTo(10000, 6);
  });
  it('rejects unknown identifiers, functions and trailing junk', () => {
    expect(() => evalExpr('foo+1', {})).toThrow();
    expect(() => evalExpr('alert(1)', {})).toThrow();
    expect(() => evalExpr('1 2', {})).toThrow();
    expect(() => evalExpr('1/0', {})).toThrow();
  });
  it('does not resolve prototype members as parameters (hasOwn, not in)', () => {
    expect(() => evalExpr('constructor', { r25: 10000 })).toThrow(/unknown parameter "constructor"/);
    expect(() => evalExpr('toString + 1', {})).toThrow(/unknown parameter "toString"/);
  });
  it('parses SPICE number suffixes', () => {
    expect(parseSpiceNumber('10k')).toBe(10000);
    expect(parseSpiceNumber('4.7meg')).toBe(4.7e6);
    expect(parseSpiceNumber('100n')).toBeCloseTo(1e-7, 18);
    expect(() => parseSpiceNumber('abc')).toThrow();
  });
});

describe('sdk netlist parser', () => {
  const NTC = '.subckt NTC A B params: r25=10k beta=3950 tempC=25\nR1 A B {r25*exp(beta*(1/(tempC+273.15)-1/298.15))}\n.ends NTC\n';
  it('parses the worked-example NTC subcircuit into a prop-bound resistor element', () => {
    const p = parseSubckt(NTC, ['A', 'B']);
    expect(p.model.type).toBe('subcircuit');
    expect(p.model.elements).toHaveLength(1);
    expect(p.model.elements[0].kernel).toBe('resistor');
    expect(p.model.pinMap).toEqual({ A: 'A', B: 'B' });
    expect(p.unsupported).toEqual([]);
    const src = p.model.elements[0].params!.resistance;
    expect('expr' in src).toBe(true);
    // resolved per instance: 25 C -> 10k, 85 C -> ~1087 ohm
    expect(resolveParam(src, { tempC: 25 }, 0)).toBeCloseTo(10000, 0);
    expect(resolveParam(src, { tempC: 85 }, 0)).toBeCloseTo(1087, 0);
  });
  it('maps .model diode cards to the pwl kernel and reports unsupported elements', () => {
    const p = parseSubckt('.subckt X A K\nD1 A K DM\n.model DM D(Vf=0.75)\nQ1 A K Z MOD\n.ends\n', ['A', 'K']);
    expect(p.model.elements[0].kernel).toBe('diode-pwl');
    expect(p.unsupported.length).toBe(1);
  });
  it('does not treat prototype members as subckt params (hasOwn, not in)', () => {
    expect(() => parseSubckt('.subckt X A B\nR1 A B constructor\n.ends\n', ['A', 'B'])).toThrow(/unknown parameter "constructor"/);
  });
  it('throws on brace expressions in .model params instead of silently using 0', () => {
    expect(() => parseSubckt('.subckt X A K params: vf=0.7\nD1 A K DM\n.model DM D(Vf={vf*2})\n.ends\n', ['A', 'K'])).toThrow(/\.model.*brace|brace.*\.model|expression/i);
  });
  it('throws on missing .subckt / .ends', () => {
    expect(() => parseSubckt('R1 A B 1k\n.ends', ['A', 'B'])).toThrow();
    expect(() => parseSubckt('.subckt X A B\nR1 A B 1k', ['A', 'B'])).toThrow();
  });
});

describe('kernel registry', () => {
  it('ships the core kernels', () => {
    for (const k of ['resistor', 'capacitor', 'inductor', 'diode-pwl', 'led-pwl', 'zener-pwl', 'voltage-source']) {
      expect(getKernel(k), k).toBeDefined();
    }
    expect(listKernels().length).toBeGreaterThanOrEqual(7);
  });
  it('declares solver capabilities truthfully per landed solver-core item', () => {
    expect(SOLVER_CAPABILITIES.trueVoltageSourceRows).toBe(true); // A
    expect(SOLVER_CAPABILITIES.newtonRaphson).toBe(true); // B
    expect(SOLVER_CAPABILITIES.shockleyJunctions).toBe(true); // B
    expect(SOLVER_CAPABILITIES.inductorDynamics).toBe(false); // E pending
    expect(SOLVER_CAPABILITIES.floatingGrounds).toBe(false); // F pending
  });
});

describe('electrical validation (gate rules)', () => {
  const basePart = (pins: string[]): PartDefinition => ({
    kind: 'x-test', name: 'x', partNumber: 'x', category: 'Custom', accuracy: 'generic-model',
    geometry: { width: 10, height: 10, pins: pins.map((id) => ({ id, label: id, type: 'passive', x: 0, y: 0 })) },
    variants: [], views: {},
  });
  it('accepts a well-formed primitive', () => {
    expect(validateElectrical(basePart(['A', 'B']), { type: 'primitive', kernel: 'resistor' })).toEqual([]);
  });
  it('rejects unknown kernels and missing pins', () => {
    const errs = validateElectrical(basePart(['A']), { type: 'primitive', kernel: 'resistor' });
    expect(errs.some((e) => e.code === 'unknown-pin')).toBe(true);
    expect(validateElectrical(basePart(['A', 'B']), { type: 'primitive', kernel: 'flux-capacitor' })[0].code).toBe('unknown-kernel');
  });
  it('rejects subcircuits referencing unknown pins/nodes', () => {
    const errs = validateElectrical(basePart(['A', 'B']), {
      type: 'subcircuit', nodes: ['X'], elements: [{ id: 'R1', kernel: 'resistor', nodes: ['X', 'Y'] }],
      pinMap: { A: 'X', Q: 'X' },
    });
    expect(errs.some((e) => e.code === 'unknown-pin')).toBe(true);
    expect(errs.some((e) => e.code === 'unknown-node')).toBe(true);
  });
  it('capability gate: vendor-model allowed on pwl junctions since solver-core B (Shockley+Newton)', () => {
    const part = basePart(['A', 'K']);
    part.accuracy = 'vendor-model';
    const errs = validateElectrical(part, { type: 'primitive', kernel: 'diode-pwl' });
    expect(errs.some((e) => e.code === 'capability')).toBe(false);
  });
  it('capability gate: vendor-model still blocked on inductors until item E (no dynamics)', () => {
    const part = basePart(['A', 'B']);
    part.accuracy = 'vendor-model';
    const errs = validateElectrical(part, { type: 'primitive', kernel: 'inductor' });
    expect(errs.some((e) => e.code === 'capability')).toBe(true);
  });
  it('capability gate: behavioral cannot claim vendor-model', () => {
    const part = basePart(['VCC', 'GND']);
    part.accuracy = 'vendor-model';
    expect(validateElectrical(part, { type: 'behavioral', bus: 'analog' }).some((e) => e.code === 'capability')).toBe(true);
  });
  it('bad netlists are reported, not swallowed', () => {
    const errs = validateElectrical(basePart(['A', 'B']), { type: 'spice', subckt: 'X', netlist: 'R1 A B 1k', pinOrder: ['A', 'B'] });
    expect(errs.some((e) => e.code === 'bad-netlist')).toBe(true);
  });
});
