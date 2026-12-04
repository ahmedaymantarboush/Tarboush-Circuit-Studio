import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { SdkConfigModal } from '../components/SdkConfigModal';
import { MCU_CATALOG, getBoardDefinition } from '../catalog/mcuCatalog';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';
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
