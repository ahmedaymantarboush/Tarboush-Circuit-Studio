import { describe, expect, it } from 'vitest';
import type { AiOperation } from '../services/ai/types';
import type { TcsProject } from '../types/circuit';
import { applyOperations } from '../services/ai/changes';
import { localizeLine } from '../services/ai/localize';
import { runTurn } from '../services/ai/agent';
import { turnToBubbles } from '../services/ai/localize';
import { DEFAULT_AI_SETTINGS } from '../services/ai/settings';
import { createFakeProvider } from '../services/ai/providers/fake';
import { AR, EN } from '../services/aiStrings';

const arabic = /[\u0600-\u06FF]/;
const base = (): TcsProject => ({
  format: 'tarboush-project', version: 1, exportedAt: '', name: 'T',
  boards: [{ id: 'uno', boardKind: 'arduino-uno', x: 0, y: 0, activeFileGroupId: 'g1', languageMode: 'arduino', serialBaudRate: 9600, libraries: [] }],
  fileGroups: { g1: [{ name: 'main.ino', content: 'void setup() {}\nvoid loop() {}\n' }] }, components: [], wires: [], activeBoardId: 'uno',
});
const part = { type: 'create_component_definition', kind: 'amp-x', name: 'Amp X', partNumber: 'a', category: 'Sensors', packageStyle: 'sensor-module', behavior: 'spi-device', pins: [{ id: 'VIN', type: 'vcc' }, { id: 'GND', type: 'gnd' }, { id: 'CLK', type: 'spi_sck' }] } as AiOperation;
// Each step runs on the project the earlier steps made, like a real proposal.
const steps: AiOperation[] = [
  { type: 'create_file', path: 'uno/a.ino', content: 'int a;\n' },
  { type: 'write_file', path: 'uno/a.ino', content: 'int b;\n' },
  { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'append', text: '// x\n' }] },
  { type: 'copy_file', from: 'uno/a.ino', to: 'uno/c.ino' },
  { type: 'move_file', from: 'uno/c.ino', to: 'uno/d.ino' },
  { type: 'delete_file', path: 'uno/d.ino' },
  part,
  { type: 'add_component', kind: 'amp-x', id: 'a1' },
  { type: 'add_component', kind: 'resistor', id: 'r1' },
  { type: 'update_component', id: 'r1', props: [{ key: 'resistance', number: 330 }] },
  { type: 'add_wire', fromNode: 'uno', fromPin: 'D13', toNode: 'a1', toPin: 'CLK' },
  { type: 'update_component_definition', kind: 'amp-x', description: 'v2' },
  { type: 'add_board', boardKind: 'arduino-uno', id: 'uno2' },
  { type: 'update_board', id: 'uno', label: 'Main' },
  { type: 'remove_board', id: 'uno2' },
  { type: 'remove_component', id: 'r1' },
];

describe('every kind of working change has an Arabic line', () => {
  it('runs each step for real and checks the English line and its Arabic form', () => {
    let p = base(); const seen: string[] = [];
    for (const op of steps) {
      const r = applyOperations(p, [op]);
      const res = r.results[0];
      expect(res.ok, `${op.type}: ${res.summary}`).toBe(true);
      const ar = localizeLine(res.summary, 'AR');
      expect(ar, `${op.type}: ${res.summary}`).toMatch(arabic);
      expect(ar).not.toBe(res.summary);
      expect(localizeLine(res.summary, 'EN')).toBe(res.summary);
      seen.push(op.type);
      p = r.project;
    }
    expect(new Set(seen).size).toBe(steps.length - 1); // add_component is used twice
  });
  it('keeps the names and numbers from the English line', () => {
    expect(localizeLine('Edit uno/main.ino (3 changes)', 'AR')).toContain('uno/main.ino');
    expect(localizeLine('Edit uno/main.ino (3 changes)', 'AR')).toContain('3');
    expect(localizeLine('Wire uno.D13 → a1.CLK', 'AR')).toContain('uno.D13');
    expect(localizeLine('Remove board "uno-2"', 'AR')).toBe('مسح بورد "uno-2"');
  });
});

describe('common failures have an Arabic line', () => {
  const cases: Array<[string, AiOperation]> = [
    ['text to find was not found', { type: 'edit_file', path: 'uno/main.ino', edits: [{ kind: 'replace', find: 'NOPE', text: 'x' }] }],
    ['does not exist', { type: 'delete_file', path: 'uno/none.ino' }],
    ['already exists', { type: 'create_file', path: 'uno/main.ino', content: 'x' }],
    ['Unknown board', { type: 'update_board', id: 'zz' }],
    ['Unknown component', { type: 'update_component', id: 'zz' }],
    ['has no pin', { type: 'add_wire', fromNode: 'uno', fromPin: 'NOPE', toNode: 'uno', toPin: 'D13' }],
    ['empty content', { type: 'write_file', path: 'uno/main.ino', content: '' }],
  ];
  it.each(cases)('%s', (_name, op) => {
    const res = applyOperations(base(), [op]).results[0];
    expect(res.ok).toBe(false);
    const ar = localizeLine(res.summary, 'AR');
    expect(ar, res.summary).toMatch(arabic);
    expect(ar).not.toBe(res.summary);
  });
  it('a line with no Arabic form is shown in English, not lost; an Arabic panel never gets an empty line', () => {
    expect(localizeLine('Some new message', 'AR')).toBe('Some new message');
    expect(localizeLine('', 'AR')).toBe('');
  });
  it('the pin-id warning is localized', () => {
    const w = applyOperations(base(), [{ type: 'create_component_definition', kind: 'my-servo', name: 'S', category: 'Motors & Actuators', packageStyle: 'sensor-module', behavior: 'servo', pins: [{ id: 'P1' }] }]).results[0].warnings![0];
    expect(localizeLine(w, 'AR')).toMatch(arabic);
    expect(localizeLine(w, 'AR')).toContain('الناقص');
  });
});

describe('notices the agent loop adds follow the language', () => {
  const big = 'x'.repeat(130_000) + '\nvoid loop() {}\n';
  const withBig = (): TcsProject => { const p = base(); p.fileGroups.g1[0].content = big; return p; };
  const run = (lang?: string) => runTurn({
    settings: { ...DEFAULT_AI_SETTINGS, apiKey: '' }, project: withBig(), history: [], userText: 'x', lang,
    provider: createFakeProvider([{ message: 'r', requestFiles: ['uno/main.ino'] }, { message: 'w', operations: [{ type: 'write_file', path: 'uno/main.ino', content: 'void setup(){}' }] }]),
  });
  it('Arabic: the dropped-rewrite notice is Arabic and keeps the file name', async () => {
    const r = await run('AR');
    const n = r.messages.map((m) => m.display ?? '').find((x) => arabic.test(x) && x.includes('uno/main.ino'));
    expect(n).toBeTruthy();
    expect(r.messages.every((m) => !arabic.test(m.text))).toBe(true); // canonical text stays English
  });
  it('English (and no language) stay as before', async () => {
    for (const lang of [undefined, 'EN']) {
      const r = await run(lang);
      expect(r.messages.some((m) => /too long to show in full/.test(m.text))).toBe(true);
    }
  });
  it('tables carry the three notices with their placeholders', () => {
    expect(EN.nClipped).toContain('{0}'); expect(AR.nClipped).toContain('{1}'); expect(AR.nBlind).toContain('{1}');
  });
});

describe('the model never sees Arabic, even on the next turn', () => {
  const big = 'x'.repeat(130_000) + '\nvoid loop() {}\n';
  it('two Arabic turns: the second provider call carries only English', async () => {
    const project = base(); project.fileGroups.g1[0].content = big;
    const fake = createFakeProvider([
      { message: 'r', requestFiles: ['uno/main.ino'] },
      { message: 'w', operations: [{ type: 'write_file', path: 'uno/main.ino', content: 'void setup(){}' }] },
      { message: 'ok' },
    ]);
    const settings = { ...DEFAULT_AI_SETTINGS, apiKey: '' };
    const r1 = await runTurn({ settings, project, history: [], userText: 'one', lang: 'AR', provider: fake });
    expect(r1.messages.some((m) => arabic.test(m.display ?? ''))).toBe(true); // the notice was really produced
    const history = [{ role: 'user' as const, text: 'one' }, ...turnToBubbles(r1, 'AR')];
    expect(history.some((m) => arabic.test(m.display ?? ''))).toBe(true);
    const before = fake.calls.length;
    await runTurn({ settings, project, history, userText: 'two', lang: 'AR', provider: fake });
    for (const c of fake.calls.slice(before)) expect(JSON.stringify(c.contents)).not.toMatch(arabic);
  });
  it('an empty model message gets an Arabic fallback on screen but English in what the next turn sends', async () => {
    const project = base();
    const settings = { ...DEFAULT_AI_SETTINGS, apiKey: '' };
    for (const ops of [[{ type: 'create_file', path: 'uno/z.ino', content: 'int z;\n' } as AiOperation], []]) {
      const fake = createFakeProvider([{ message: '', operations: ops }, { message: 'ok' }]);
      const r1 = await runTurn({ settings, project, history: [], userText: 'one', lang: 'AR', provider: fake });
      const bubbles = turnToBubbles(r1, 'AR');
      expect(bubbles.at(-1)!.display).toMatch(arabic);
      expect(bubbles.at(-1)!.text).not.toMatch(arabic);
      const before = fake.calls.length;
      await runTurn({ settings, project, history: [{ role: 'user', text: 'one' }, ...bubbles], userText: 'two', lang: 'AR', provider: fake });
      for (const c of fake.calls.slice(before)) expect(JSON.stringify(c.contents)).not.toMatch(arabic);
    }
  });
});
