import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { SdkConfigModal } from '../components/SdkConfigModal';
import { MCU_CATALOG, getBoardDefinition, getDefaultSdkConfig } from '../catalog/mcuCatalog';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsBoard } from '../types/circuit';

// The sdkconfig PSRAM checkbox is on by default for every S3 board, saves with the project, and now reaches the engine: the S3
// kind carries 8 MB and the option switches it off. These tests hold that in both directions - the modal says what is and is
// not simulated where the checkbox is, the ledger rows it names are in the state it claims, and the wiring stays wired.

const root = path.resolve(__dirname, '../..');
const gaps = () => JSON.parse(fs.readFileSync(path.join(root, 'docs/ledgers/known-gaps.json'), 'utf8')).entries as Array<Record<string, string>>;

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== '__tests__' && e.name !== 'node_modules') walk(p, out); }
    else if (/\.tsx?$/.test(e.name)) out.push(p);
  }
  return out;
}

// server/ and desktop/ ship with the app and are not under src/, so a claim about what reads the sdkconfig has to look there
// too. Dependency and build output is skipped, and release/ is skipped because it is untracked and gitignored (git ls-files
// release returns nothing): it is local build output, not source. Including it would be worse than noise - a minified bundle
// contains every field name, so the walk would report one bundle as a consumer of all nine fields.
function walkOutside(): string[] {
  const out: string[] = [];
  const skip = new Set(['node_modules', 'dist', 'build', 'release', '__tests__', '.git']);
  const visit = (dir: string) => {
    if (!fs.existsSync(dir)) return;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(e.name)) continue;
      const p = path.join(dir, e.name);
      if (e.isDirectory()) visit(p);
      else if (/\.(tsx?|mjs|cjs|js)$/.test(e.name)) out.push(p);
    }
  };
  visit(path.join(root, 'server'));
  visit(path.join(root, 'desktop'));
  return out;
}

describe('the PSRAM option says what it does', () => {
  it('the sdkconfig modal says what is simulated, where the checkbox is, and names the gap that is left', () => {
    const boardDef = getBoardDefinition('esp32-s3');
    const board = { id: 'b1', boardKind: 'esp32-s3', x: 100, y: 100 } as unknown as TcsBoard;
    const html = renderToStaticMarkup(React.createElement(SdkConfigModal, { board, boardDef, onSave: () => {}, onClose: () => {} }));
    expect(html).toContain('CONFIG_SPIRAM_SUPPORT');
    expect(html).toContain('0x3C000000');
    expect(html).toContain('2 MB of PSRAM'); // the plain DevKitC-1 card says none or 2 MB, and 2 MB is what it gets
    expect(html).toContain('psram-partially-modelled');
    // The old line claimed the engine had no PSRAM at all. If it comes back, the wiring went away with it.
    expect(html).not.toMatch(/Not simulated yet/);
  });

  it('the closed row records the measurement it was closed on, and the row the modal names for what is left is open', () => {
    const closed = gaps().find((g) => g.id === 'mcu-psram-not-simulated');
    expect(closed, 'the closed row must still exist').toBeTruthy();
    expect(closed!.status).toBe('closed');
    expect(closed!.closedReason).toMatch(/0x3C000000/);
    expect(closed!.closedReason).toMatch(/gpio2 high/);
    expect(closed!.closedReason).toMatch(/gpio2 low/);
    expect(fs.existsSync(path.join(root, closed!.evidence)), closed!.evidence).toBe(true);

    const open = gaps().find((g) => g.id === 'psram-partially-modelled');
    expect(open, 'the modal points at a row that must exist').toBeTruthy();
    expect(open!.status).toBe('open');
    // patches 0006, 0009 and 0010 made the SPI1 command path partly modelled and the row's update (50c0a891) says so, so the
    // phrase this asserted was the stale side; the row still names what is left, and /psramMb 0/ below still holds it to it
    expect(open!.summary).toMatch(/SPI1 command path/);
    expect(open!.summary).toMatch(/psramMb 0/);
    expect(fs.existsSync(path.join(root, open!.evidence)), open!.evidence).toBe(true);
  });

  it("the modal states the board's own PSRAM, and says nothing is simulated when the board has no engine row", () => {
    const line = (kind: string) => {
      const boardDef = getBoardDefinition(kind);
      const board = { id: 'b1', boardKind: kind, x: 100, y: 100 } as unknown as TcsBoard;
      return renderToStaticMarkup(React.createElement(SdkConfigModal, { board, boardDef, onSave: () => {}, onClose: () => {} }));
    };
    expect(line('esp32-s3')).toMatch(/2 MB of PSRAM/);
    for (const kind of ['esp32-s3-n16r8', 'esp32-s3-cam-n16r8', 'xiao-esp32-s3', 'metro-esp32-s3', 'arduino-nano-esp32']) {
      expect(line(kind), kind).toMatch(/8 MB of PSRAM/);
      expect(line(kind), kind).not.toMatch(/does not run on the esp32sim engine/);
    }
    // A chip the engine gives no PSRAM says so instead of pretending the tick does something.
    expect(line('esp32-devkit-v1')).toMatch(/No PSRAM on this board/);
    expect(line('esp32-c3')).toMatch(/No PSRAM on this board/);
    // A kind with no engine row never gets a worker: the tick changes nothing, so the modal must say that, not promise PSRAM.
    expect(line('esp32-s2')).toMatch(/does not run on the esp32sim engine yet/);
    expect(line('esp32-s2')).not.toMatch(/of PSRAM in the cache window/);
  });

  // The panel makes nine claims: three options are read by something, six are read by nothing but the panel, its type and its
  // default. Those claims were pinned to a list in sdkConfigHonesty.test.tsx, which only says what the panel shows - remove a
  // consumer and the panel goes on claiming it while everything stays green. This case holds each claim against the tree:
  // the exact file set for every field, and nothing outside src reading the project's sdkconfig at all.
  it('pins the exact file set that reads each sdkconfig field, so a claim cannot outlive its consumer', () => {
    const files = walk(path.join(root, 'src'));
    const who = (re: RegExp) =>
      files.filter((f) => re.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(root, f).split(path.sep).join('/')).sort();
    const field = (name: string) => who(new RegExp(`\\b${name}\\b`));
    // Read by the engine, and by the app where it shows or sends the value. If one of these goes, the panel must stop saying
    // the engine reads it - and this list is where that is noticed.
    expect(field('cpuFreqMhz'), 'cpuFreqMhz').toEqual([
      'src/App.tsx',
      'src/catalog/mcuCatalog.ts',
      'src/components/CircuitCanvas.tsx',
      'src/components/EditorExtraModals.tsx',
      'src/components/LinuxAndFsPanels.tsx',
      'src/components/SdkConfigModal.tsx',
      'src/simulation/cPythonRuntime.ts',
      'src/simulation/esp32sim/workerPool.ts',
      'src/types/circuit.ts',
    ]);
    expect(field('flashSizeMb'), 'flashSizeMb').toEqual([
      'src/App.tsx',
      'src/catalog/mcuCatalog.ts',
      'src/components/SdkConfigModal.tsx',
      'src/simulation/cPythonRuntime.ts',
      'src/types/circuit.ts',
    ]);
    // Read by nothing outside the panel, the type that declares it and the default that fills it in.
    const panelOnly = ['src/catalog/mcuCatalog.ts', 'src/components/SdkConfigModal.tsx', 'src/types/circuit.ts'];
    for (const name of ['freeRtosHz', 'logLevel', 'wifiEnabled', 'bleEnabled', 'stackSizeBytes']) {
      expect(field(name), name).toEqual(panelOnly);
    }
    // `target` is a word the whole app uses, so this one is matched as the field being read, not as a word.
    // `target` is read by the engine too - cPythonRuntime prints it in the ESP-ROM boot banner - which is why the panel says
    // four reads and not three. Found by this walk; the panel was claiming three.
    expect(who(/(?:sdkConfig|cfg)\??\.target\b/), 'sdkConfig.target is read by the panel and the boot banner').toEqual(['src/components/SdkConfigModal.tsx', 'src/simulation/cPythonRuntime.ts']);
    // And nothing outside src reads the project's sdkconfig: the claims are about this tree, not about a subset of it.
    const outside = walkOutside();
    // A floor, so a moved or renamed directory cannot turn this into a vacuous pass: twenty-seven files today.
    expect(outside.length, 'the outside walk found the app-side sources').toBeGreaterThan(20);
    expect(outside.filter((f) => /sdkConfig/.test(fs.readFileSync(f, 'utf8'))), 'server and desktop do not read sdkConfig').toEqual([]);
  });

  // The file-set walk says which files read flashSizeMb, not how many times each does, so removing one of its two reads would
  // pass it. These two cases hold the behaviour instead, and a refactor that folds the value into a template string keeps them
  // green: the ESP-IDF banner prints the configured size, and the monitor's flash region is the same number in KB.
  it('the ESP-IDF banner and the flash region both follow the saved flash size', () => {
    const run = (flashSizeMb: number) => {
      const def = getBoardDefinition('esp32-s3');
      const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 'flash', activeBoardId: 'b',
        boards: [{ id: 'b', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [],
          sdkConfig: { ...getDefaultSdkConfig(def), flashSizeMb } }],
        fileGroups: { g: [{ name: 'main.c', content: 'void app_main(void) {}' }] }, components: [], wires: [] } as any);
      for (let i = 0; i < 3; i++) e.step(20);
      const serial = Object.values(e.getSerialLogs() as Record<string, string>)[0] ?? '';
      const monitor = e.getBoardMonitor('b') as any;
      const flashRow = (monitor?.summary ?? []).find((r: any[]) => r[0] === 'Flash / RAM')?.[1] as string | undefined;
      return { serial, flashRow };
    };
    const eight = run(8);
    expect(eight.serial, 'the banner prints the saved size').toContain('(8MB Flash)');
    expect(eight.flashRow, 'and the monitor region is the same number in KB').toMatch(/^8192 KB \//);
    const four = run(4);
    expect(four.serial).toContain('(4MB Flash)');
    expect(four.flashRow).toMatch(/^4096 KB \//);
  });

  it('pins the wiring: the option has a consumer, each S3 board card states its PSRAM, and the chips without PSRAM still have none', () => {
    // Wiring psramEnabled into the engine means a fourth file reads it. If that consumer goes away the option is inert again,
    // so this list changes on purpose or not at all.
    const consumers = walk(path.join(root, 'src'))
      .filter((f) => /psramEnabled/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f).split(path.sep).join('/'))
      .sort();
    expect(consumers).toEqual(['src/catalog/mcuCatalog.ts', 'src/components/SdkConfigModal.tsx', 'src/simulation/esp32sim/workerPool.ts', 'src/types/circuit.ts']);
    expect(KIND_TUPLES['esp32-s3'].psramMb).toBe(8); // the kind fallback; the board's own card decides
    expect(KIND_TUPLES['esp32-s3-n16r8'].psramMb).toBe(8);
    expect(getBoardDefinition('esp32-s3').psramKb).toBe(2048);
    expect(getBoardDefinition('esp32-s3-n16r8').psramKb).toBe(8192);
    // The first sentence is only true for a board the engine can run: any card that states PSRAM must have a row.
    for (const b of MCU_CATALOG.filter((d) => d.psramKb !== undefined && d.psramKb > 0)) {
      expect(KIND_TUPLES[b.kind], `${b.name} states PSRAM but has no engine row`).toBeTruthy();
    }
    for (const kind of ['esp32-devkit-v1', 'esp32-c3', 'esp32-c3-supermini']) expect(KIND_TUPLES[kind].psramMb, kind).toBe(0);
  });
});
