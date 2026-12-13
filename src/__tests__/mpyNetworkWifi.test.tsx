// MicroPython's network module on the Pico boards: the notice names the Wi-Fi radio, and the Pico W's card says the radio is
// not available yet. Measured 2026-12-09 on rp2040-pico-w: `network.WLAN(network.STA_IF).isconnected()` printed 0 with
// "The call returned 0 and did nothing", which never said Wi-Fi. Real MicroPython: ports/rp2/boards/RPI_PICO_W/mpconfigboard.h
// sets MICROPY_PY_NETWORK 1, RPI_PICO does not, and docs.micropython.org/en/latest/rp2/quickref.html puts the WLAN section under
// "This section applies only to devices that include WiFi support".
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { BoardSimulatorsPage } from '../pages/BoardSimulatorsPage';
import { ComponentPickerModal } from '../components/ComponentPickerModal';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => { document.body.innerHTML = ''; });

const PICO_W = 'rp2040-pico-w';
const PICO = 'rp2040-pico';

function run(kind: string, body: string) {
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'wifi', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.py', content: `${body}\n` }] }, components: [], wires: [] } as any);
  for (let i = 0; i < 4; i++) e.step(20);
  const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
  const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim')
    .map((x) => ({ summary: String(x.summary), detail: String(x.detail ?? '') }));
  return { out, notices };
}
const byKind = (k: string) => MCU_CATALOG.find((b) => b.kind === k)!;

// B on eff8b50d3: the read path and the object-print path only asserted the prefix before the sentence, so the clause
// that says what does drive the radio could be reverted in both and every case stayed green. This loops the three homes
// of the notice - a call, a read and printing the object - and holds each one to the same pair.
describe('every home of the Wi-Fi notice carries the clause, not just the call', () => {
  const PROGRAMS: Array<[string, string, RegExp]> = [
    ['call', 'w.isconnected()', /network\.WLAN\.isconnected\(\): Wi-Fi in MicroPython is not wired/],
    ['read', 'w.status', /network\.WLAN\(STA_IF\)\.status: reading it returned 0/],
    ['show', 'w', /printing the WLAN object shows <WLAN object>/],
  ];
  it('the Pico W notice says what does drive the radio, in all three homes, and never that Wi-Fi is unmodelled', () => {
    for (const [how, body, prefix] of PROGRAMS) {
      const r = run(PICO_W, `import network\nw = network.WLAN(network.STA_IF)\nprint(${body})`);
      const joined = r.notices.map((n) => `${n.summary} ${n.detail}`).join(' | ');
      expect(joined, `${how}: the notice is there`).toMatch(prefix);
      expect(joined, `${how}: the clause says what does drive it`).toMatch(/Arduino sketches drive it against simulated access points/);
      expect(joined, `${how}: never that Wi-Fi is unmodelled`).not.toMatch(/does not model Wi-Fi/);
    }
  });
});

describe('the Wi-Fi notice names the radio', () => {
  it('Pico W: isconnected() says Wi-Fi and names the CYW43439, not "did nothing"', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(w.isconnected())');
    expect(r.out).toEqual(['0']);
    const joined = r.notices.map((n) => `${n.summary} ${n.detail}`).join(' | ');
    expect(joined).toMatch(/network\.WLAN\.isconnected\(\): Wi-Fi in MicroPython is not wired to the simulated radio on this build, so it returned 0/);
    expect(joined).toMatch(/CYW43439/);
    expect(joined).toMatch(/a real Pico W reports|the board reports the Wi-Fi state/);
    // The notice must not say the simulator has no radio: it has one, and Arduino sketches drive it. What is missing is
    // the MicroPython module's path to it, and the notice says that instead (main, 13 Dec: the wording overclaimed).
    expect(joined).toMatch(/Arduino sketches drive it against simulated access points/);
    expect(joined).not.toMatch(/does not model Wi-Fi/);
  });

  it('Pico (no W): the same program says the board has no radio, and what real hardware does', () => {
    const r = run(PICO, 'import network\nw = network.WLAN(network.STA_IF)\nprint(w.isconnected())');
    expect(r.out).toEqual(['0']);
    const joined = r.notices.map((n) => `${n.summary} ${n.detail}`).join(' | ');
    expect(joined).toMatch(/network\.WLAN\.isconnected\(\): this board has no Wi-Fi radio, so it returned 0/);
    expect(joined).toMatch(/ImportError/);
    expect(joined).not.toMatch(/CYW43439/);
  });

  it('every WLAN method names Wi-Fi, on both Pico boards', () => {
    for (const board of [PICO_W, PICO]) {
      for (const call of ['w.active(True)', 'w.connect("ssid", "key")', 'w.disconnect()', 'w.status()',
        'w.scan()', 'w.config("mac")', 'w.ifconfig()', 'w.ipconfig("addr4")']) {
        const r = run(board, `import network\nw = network.WLAN(network.STA_IF)\n${call}\nprint("after")`);
        expect(r.out, `${board} ${call} still runs the next statement`).toEqual(['after']);
        expect(r.notices.length, `${board} ${call} is loud`).toBeGreaterThan(0);
        expect(r.notices.map((n) => n.summary).join('|'), `${board} ${call} names Wi-Fi`).toMatch(/Wi-Fi/);
      }
    }
  });

  it('a module function outside WLAN is loud too, and names Wi-Fi', () => {
    const r = run(PICO_W, 'import network\nnetwork.hostname("pico")\nprint("after")');
    expect(r.out).toEqual(['after']);
    expect(r.notices.map((n) => n.summary).join('|')).toMatch(/network\.hostname\(\): Wi-Fi in MicroPython is not wired/);
  });

  // Reviewer B, block 1: reading an attribute of the WLAN object printed 0 with nothing on the Sim bus, where the base tree at
  // least said it was reading the attribute of a number. Every attribute read now goes through the same Wi-Fi notice.
  it('reading an attribute of a WLAN object names Wi-Fi, on both Pico boards', () => {
    for (const board of [PICO_W, PICO]) {
      for (const attr of ['w.status', 'w.ifconfig']) {
        const r = run(board, `import network\nw = network.WLAN(network.STA_IF)\nprint(${attr})`);
        expect(r.notices.map((n) => n.summary).join('|'), `${board} ${attr} is loud and names Wi-Fi`).toMatch(/Wi-Fi/);
      }
    }
  });

  // Reviewer B, block 2: print(w) printed "[object Object]" and print([w]) "[[object Object]]", both silent, where the base tree
  // printed 0 with a notice. The object now shows as the simulator's own shape, and a bare print(w) names the radio as well.
  it('printing the WLAN object shows a repr and names Wi-Fi, not [object Object]', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(w)');
    expect(r.out).toEqual(['<WLAN object>']);
    expect(r.notices.map((n) => n.summary).join('|')).toMatch(/Wi-Fi/);
    const inList = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint([w])');
    expect(inList.out.join('')).not.toMatch(/object Object/);
    expect(inList.out.join('')).toMatch(/WLAN object/);
  });

  it('an f-string on the WLAN object shows the repr, and no shape leaks [object Object]', () => {
    const shown = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(f"{w!s}")');
    expect(shown.out).toEqual(['<WLAN object>']);
    expect(shown.notices.map((n) => n.summary).join('|')).toMatch(/f-string field on the WLAN object shows <WLAN object>/);
    // The shapes the format engine cannot take print an empty field and keep the str.format notice, which is true and loud.
    // What they must NOT do is carry the Wi-Fi notice that says the field shows the repr: that claim was false on a4c8b4d13.
    for (const field of ['f"{w}"', 'f"{w!r}"', '"{}".format(w)', 'f"{w:>12}"', 'f"{w}|{w!s}"']) {
      const r = run(PICO_W, `import network\nw = network.WLAN(network.STA_IF)\nprint(${field})`);
      const joined = r.notices.map((n) => n.summary).join('|');
      expect(r.out, field).toEqual([]);
      expect(r.notices.length, `${field} is loud`).toBeGreaterThan(0);
      expect(joined, field).not.toMatch(/shows <WLAN object>/);
      expect(joined, field).not.toMatch(/object Object/);
    }
    const inList = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(f"{[w]}")');
    expect(inList.out).toEqual(['[<WLAN object>]']);
  });

  it('the print notice says what was shown, and claims no value it did not produce', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(w)');
    const joined = r.notices.map((n) => `${n.summary} ${n.detail ?? ''}`).join('|');
    expect(joined).toMatch(/printing the WLAN object shows <WLAN object>/);
    expect(joined).not.toMatch(/returned 0/);
    expect(joined).not.toMatch(/WLAN\(STA_IF\)\(\)/);
  });

  it('the attribute-read notice says it was a read, not a call', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nprint(w.status)');
    const joined = r.notices.map((n) => n.summary).join('|');
    expect(joined).toMatch(/network\.WLAN\(STA_IF\)\.status: reading it returned 0/);
    expect(joined).not.toMatch(/\.status\(\)/);
  });

  it('a property the program set on the object is read back, not shadowed by the notice', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nw.status = 7\nprint(w.status)');
    expect(r.out).toEqual(['7']);
    expect(r.notices).toEqual([]);
  });

  it('one notice per call, not one per loop turn', () => {
    const r = run(PICO_W, 'import network\nw = network.WLAN(network.STA_IF)\nfor i in range(3):\n    print(w.isconnected())');
    expect(r.out).toEqual(['0', '0', '0']);
    const seen = r.notices.filter((n) => /isconnected/.test(n.summary));
    expect(seen).toHaveLength(1);
    // the surviving notice has to name Wi-Fi, so this case cannot pass on the old generic notice
    expect(seen[0].summary).toMatch(/Wi-Fi/);
  });

  it('a program that waits for isconnected() never leaves the loop, and the engine still returns each step', () => {
    const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'wait', activeBoardId: 'b',
      boards: [{ id: 'b', boardKind: PICO_W, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'micropython', serialBaudRate: 115200, libraries: [] }],
      fileGroups: { g: [{ name: 'main.py', content: 'import network, machine\nw = network.WLAN(network.STA_IF)\nwhile not w.isconnected():\n    machine.idle()\nprint("connected")\n' }] },
      components: [], wires: [] } as any);
    for (let i = 0; i < 4; i++) e.step(20); // each step returns: the loop does not hang the engine
    const out = ((Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '').split(/\r?\n/)).filter((l) => l !== '');
    expect(out).toEqual([]); // "connected" is never printed: isconnected() is 0 forever
    const notices = (e.getProtocolEvents() as any[]).filter((x) => x.bus === 'Sim').map((x) => String(x.summary));
    expect(notices.filter((n) => /isconnected/.test(n))).toHaveLength(1); // said once, not once per turn
    expect(notices.join('|')).toMatch(/Wi-Fi in MicroPython is not wired/); // and the one notice names Wi-Fi
  });

  it('network.STA_IF and AP_IF are the interface numbers MicroPython uses (0 and 1)', () => {
    for (const board of [PICO_W, PICO]) {
      expect(run(board, 'import network\nprint(network.STA_IF)\nprint(network.AP_IF)').out).toEqual(['0', '1']);
    }
  });

  it('a board with a radio that this simulator does not model for MicroPython says so, without claiming the board has none', () => {
    const r = run('esp32-s3', 'import network\nw = network.WLAN(network.STA_IF)\nprint(w.isconnected())');
    expect(r.out).toEqual(['0']);
    const joined = r.notices.map((n) => `${n.summary} ${n.detail}`).join(' | ');
    expect(joined).toMatch(/Wi-Fi in MicroPython is not wired to the simulated radio/);
    expect(joined).toMatch(/Wi-Fi radio/);
    expect(joined).not.toMatch(/has no Wi-Fi radio/);
  });
});

describe('the Pico W card says the radio is not available yet', () => {
  it('carries the plan string, and the Pico does not carry a Wi-Fi claim', () => {
    expect(byKind(PICO_W).simNote).toBe('Wi-Fi not available yet.');
    expect(byKind(PICO).simNote).toBeUndefined();
  });

  it('the boards page shows it on the Pico W card', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => createRoot(host).render(<BoardSimulatorsPage lang="en" onLaunchBoard={() => {}} onOpenDatasheet={() => {}} />));
    const cards = Array.from(host.querySelectorAll('.showcase-card'));
    const picoW = cards.find((c) => /Raspberry Pi Pico W/.test(c.textContent ?? ''));
    expect(picoW, 'the Pico W card is on the page').toBeTruthy();
    expect(picoW!.textContent).toContain('Wi-Fi not available yet.');
    const pico = cards.find((c) => /Raspberry Pi Pico \(RP2040\)/.test(c.textContent ?? ''));
    expect(pico!.textContent).not.toContain('Wi-Fi not available yet.');
  });

  it('the picker shows it on the Pico W board card', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => createRoot(host).render(<ComponentPickerModal components={[]} onAddComponent={() => {}} onAddBoard={() => {}}
      onEditComponent={() => {}} onCreateNewComponent={() => {}} onOpenDatasheet={() => {}} onClose={() => {}} lang="en" />));
    const boardsTab = Array.from(host.querySelectorAll('button')).find((b) => /MCUs & Dev Kits/.test(b.textContent ?? ''));
    expect(boardsTab, 'the boards tab is there').toBeTruthy();
    act(() => { boardsTab!.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
    const picoW = Array.from(host.querySelectorAll('div')).find((d) => /^Raspberry Pi Pico W/.test(d.textContent ?? '') && d.children.length <= 2);
    expect(picoW, 'the Pico W board card is on the page').toBeTruthy();
    expect(host.textContent).toContain('Wi-Fi not available yet.');
  });
});
