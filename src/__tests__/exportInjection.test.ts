// Exporters must not let user text (labels, ids, pin ids, project name, props) add netlist directives, control lines or extra records.
import { describe, expect, it } from 'vitest';
import { circuit, wire } from './golden/harness';
import { exportBomCsv, exportKicadNetlist, exportSpiceNetlist } from '../services/exportService';

const EVIL = 'x\n.include /etc/passwd\n.control\nshell id\n.endc\r.lib evil.lib';
const ELEMENT = /^[RCDVXLQM][A-Za-z0-9_]*( [A-Za-z0-9_.+-]+)+$/;
/** Every line of a SPICE file is blank, one `* ` comment line, `.tran`, `.end`, or an element line of plain ASCII tokens. */
const badLines = (net: string) => net.split('\n').filter((l) => !(l === '' || /^\* [^\r\n]*$/.test(l) || l === '.tran 1m 100m' || l === '.end' || ELEMENT.test(l)));
const build = (kind: string, label: string, props: Record<string, unknown> = {}) => {
  const p: any = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'r', kind: 'resistor', props: { resistance: 220 } }, { id: 'u', kind, props }], [
    wire('1', ['v', 'OUT'], ['r', 'A']), wire('2', ['r', 'B'], ['u', kind === 'resistor' ? 'A' : kind === 'led-bar-graph' ? 'A1' : 'A']), wire('3', ['u', kind === 'led-bar-graph' ? 'K1' : kind === 'resistor' ? 'B' : 'K'], ['g', 'GND'])]);
  p.components.find((c: any) => c.id === 'u').label = label;
  return p;
};

describe('SPICE export keeps user text out of the netlist', () => {
  for (const kind of ['led-bar-graph', 'resistor', 'led-red', 'capacitor-ceramic']) {
    it(`${kind}: a label with newlines and .include/.control/.lib adds no directive or control line`, () => {
      const net = exportSpiceNetlist(build(kind, EVIL));
      expect(badLines(net)).toEqual([]);
      expect(net).not.toMatch(/^\.(include|control|lib|endc)/m);
      expect(net).not.toMatch(/\r/);
    });
  }
  it('project name with newlines and a directive stays on comment lines', () => {
    const p = build('led-red', 'ok'); p.name = EVIL;
    const net = exportSpiceNetlist(p);
    expect(badLines(net)).toEqual([]);
    expect(net.split('\n').filter((l) => /include|control|endc|shell/.test(l)).every((l) => l.startsWith('* '))).toBe(true);
  });
  it('component id and pin id with newlines (disconnected-net names) add no line', () => {
    const p = build('led-red', 'ok');
    p.components.push({ id: 'z\n.include /tmp/a', kind: 'led-red', x: 0, y: 0 });
    p.wires.push(wire('9', ['z\n.include /tmp/a', 'A\n.include /tmp/b'], ['r', 'A']));
    const net = exportSpiceNetlist(p);
    expect(badLines(net)).toEqual([]);
    expect(net).not.toMatch(/^\.include/m);
  });
  it('numeric props: text, NaN and Infinity never reach the netlist as typed; the default is used and the line stays an element line', () => {
    for (const bad of ['1\n.include /etc/passwd', Number.NaN, Number.POSITIVE_INFINITY, '1e999', -5]) {
      const p = build('resistor', 'ok', { resistance: bad });
      const net = exportSpiceNetlist(p);
      expect(badLines(net)).toEqual([]);
      expect(net).not.toMatch(/NaN|Infinity|include/);
    }
    expect(exportSpiceNetlist(build('resistor', 'ok', { resistance: 4700 }))).toMatch(/ 4700\n/);
  });
  it('the bar graph is ten diode lines, each naming a model, and the file says no .model line is written for it', () => {
    const net = exportSpiceNetlist(build('led-bar-graph', 'bar'));
    expect(net.split('\n').filter((l) => /^D\w* /.test(l) && /HDSP_4830/.test(l))).toHaveLength(10);
    expect(net).toMatch(/^\* No \.model or \.subckt line is written for: .*HDSP_4830/m);
    expect(net).not.toMatch(/^\.model/m);
  });
});

describe('KiCad and BOM exports escape user text', () => {
  it('KiCad: a label with a quote, parenthesis and newline stays inside its own (comp ...) record', () => {
    const p = build('led-red', 'a")\n(comp (ref "evil") (value "x");');
    const k = exportKicadNetlist(p).replace(/"(?:\\.|[^"\\])*"/g, '""'); // string literals removed: only real records remain
    expect((k.match(/\(comp /g) ?? []).length).toBe(p.components.length + p.boards.length);
    expect(k).not.toMatch(/evil/);
  });
  it('BOM: a label with a quote and newline stays in one cell and a leading = is neutralised', () => {
    const p = build('led-red', '=1+1"\nfake,row,here');
    const csv = exportBomCsv(p);
    const dataRows = csv.split('\n').filter((l) => l !== '');
    expect(dataRows.some((l) => /^fake,row/.test(l))).toBe(false);
    expect(csv).not.toMatch(/(^|,)"?=1\+1/m);
  });
});

describe('SPICE export says when it replaced a value', () => {
  const rc = (kind: string, props: Record<string, unknown>) => {
    const p: any = circuit([{ id: 'v', kind: 'power-5v' }, { id: 'g', kind: 'power-gnd' }, { id: 'u', kind, props }], [wire('1', ['v', 'OUT'], ['u', 'A']), wire('2', ['u', 'B'], ['g', 'GND'])]);
    return exportSpiceNetlist(p);
  };
  it('an out-of-range or non-numeric resistance writes the default and a comment line naming it', () => {
    for (const bad of [-5, 'abc', Number.NaN, 1e30, '1; .include x']) {
      const net = rc('resistor', { resistance: bad });
      expect(net).toMatch(/^\* Value replaced: the resistance of \d+ is not a usable number, so 220 ohm is written\.$/m);
      expect(badLines(net)).toEqual([]);
    }
  });
  it('a bad capacitance gets the same comment, a good value and a missing value do not', () => {
    expect(rc('capacitor-ceramic', { capacitanceUf: 'x' })).toMatch(/^\* Value replaced: the capacitance of \d+ is not a usable number, so 10 uF is written\.$/m);
    expect(rc('capacitor-ceramic', { capacitanceUf: 4.7 })).not.toMatch(/Value replaced/);
    expect(rc('resistor', { resistance: 330 })).not.toMatch(/Value replaced/);
    expect(rc('resistor', {})).not.toMatch(/Value replaced/);
  });
});
