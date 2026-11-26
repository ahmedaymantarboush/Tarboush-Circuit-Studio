// ESP32-S3-DevKitC-1 comes in two revisions (user guide v1.1, Hardware Revision Details): the initial version has the RGB LED on GPIO48, v1.1 on GPIO38.
// The board carries an optional `revision`; no revision means the initial version, which is what saved projects always had.
import { describe, expect, it } from 'vitest';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { normalizeTcsProject } from '../services/exportService';
import { SimulationEngine } from '../simulation/simulationEngine';

const KINDS = ['esp32-s3', 'esp32-s3-n16r8'];
const project = (kind: string, revision?: string) => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'rev', activeBoardId: 'b',
  boards: [{ id: 'b', boardKind: kind, x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [], ...(revision ? { revision } : {}) }],
  fileGroups: { g: [{ name: 'main.ino', content: 'void setup(){ pinMode(LED_BUILTIN, OUTPUT); digitalWrite(LED_BUILTIN, HIGH); }\nvoid loop(){ delay(100); }' }] },
  components: [], wires: [],
}) as any;
const volts = (p: any) => { const e = new SimulationEngine(p); for (let i = 0; i < 5; i++) e.step(20); return e.getTelemetry().nodeVoltages as Record<string, number>; };

describe.each(KINDS)('%s revisions', (kind) => {
  it('offers the initial version (GPIO48, default) and v1.1 (GPIO38), labelled', () => {
    const d = getBoardDefinition(kind);
    expect(d.revisions?.map((r) => r.id)).toEqual(['initial', 'v1.1']);
    expect(d.revisions![0].label).toMatch(/initial/i);
    expect(d.revisions![0].label).toContain('GPIO48');
    expect(d.revisions![1].label).toContain('v1.1');
    expect(d.revisions![1].label).toContain('GPIO38');
    expect(d.builtInLedGpio).toBe(48);
  });
  it('getBoardDefinition resolves the revision: none or initial = 48, v1.1 = 38, unknown = default', () => {
    expect(getBoardDefinition(kind).builtInLedGpio).toBe(48);
    expect(getBoardDefinition(kind, [], 'initial').builtInLedGpio).toBe(48);
    expect(getBoardDefinition(kind, [], 'v1.1').builtInLedGpio).toBe(38);
    expect(getBoardDefinition(kind, [], 'v9').builtInLedGpio).toBe(48);
  });
  it('LED_BUILTIN in a sketch drives GPIO48 by default and GPIO38 on v1.1, and not the other', () => {
    const a = volts(project(kind));
    expect(a['b:GPIO48']).toBeGreaterThan(2.8);
    expect(a['b:GPIO38'] ?? 0).toBeLessThan(0.5);
    const b = volts(project(kind, 'v1.1'));
    expect(b['b:GPIO38']).toBeGreaterThan(2.8);
    expect(b['b:GPIO48'] ?? 0).toBeLessThan(0.5);
  });
});
it('a board with no revisions ignores a revision id', () => {
  const d = getBoardDefinition('esp32-cam', [], 'v1.1');
  expect(d.revisions).toBeUndefined();
  expect(d.builtInLedGpio).toBe(4);
});
it('the revision survives a project save and load; a saved project without one stays on the initial version', () => {
  const kept = normalizeTcsProject(JSON.parse(JSON.stringify(project('esp32-s3-n16r8', 'v1.1')))).project;
  expect(kept.boards[0].revision).toBe('v1.1');
  const old = normalizeTcsProject(JSON.parse(JSON.stringify(project('esp32-s3-n16r8')))).project;
  expect(old.boards[0].revision).toBeUndefined();
  expect(getBoardDefinition(old.boards[0].boardKind, [], old.boards[0].revision).builtInLedGpio).toBe(48);
});
it('a user-defined (custom) board keeps its own definition whatever revision id the project carries', () => {
  const mine = { ...getBoardDefinition('esp32-s3'), kind: 'my-board' };
  expect(getBoardDefinition('my-board', [mine], 'v1.1')).toBe(mine);
  expect(getBoardDefinition('my-board', [mine], 'v1.1').builtInLedGpio).toBe(48);
});

import { REVISION_TEXT, getStarterTemplatesForProjectBoard } from '../catalog/mcuCatalog';

describe('starter firmware for a board in a project uses its revision', () => {
  const board = (kind: string, revision?: string) => project(kind, revision).boards[0];
  it.each(KINDS)('%s: every starter template writes GPIO48 by default and GPIO38 on v1.1', (kind) => {
    const dflt = getStarterTemplatesForProjectBoard(board(kind));
    const v11 = getStarterTemplatesForProjectBoard(board(kind, 'v1.1'));
    expect(dflt.length).toBeGreaterThanOrEqual(4);
    expect(v11.map((t) => t.id)).toEqual(dflt.map((t) => t.id));
    const led = (code: string) => (/(?:GPIO_NUM_|LED_PIN |LED_GPIO |Pin\()(\d+)/.exec(code) ?? [])[1];
    for (const t of dflt.filter((t) => led(t.code))) expect(led(t.code)).toBe('48');
    for (const t of v11.filter((t) => led(t.code))) expect(led(t.code)).toBe('38');
    expect(v11.filter((t) => led(t.code)).length).toBeGreaterThanOrEqual(4);
  });
});

describe('revision selector text exists in Arabic', () => {
  it('title, note, default word and both revision labels are Arabic and keep the GPIO number', () => {
    const arabic = /[\u0600-\u06FF]/;
    for (const v of Object.values(REVISION_TEXT.AR)) expect(v).toMatch(arabic);
    const [a, b] = getBoardDefinition('esp32-s3').revisions!;
    expect(a.labelAr).toMatch(arabic); expect(a.labelAr).toContain('GPIO48');
    expect(b.labelAr).toMatch(arabic); expect(b.labelAr).toContain('GPIO38');
    expect(REVISION_TEXT.EN.note).toMatch(/next time/);
  });
});
