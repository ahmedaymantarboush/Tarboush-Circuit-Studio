import React from 'react';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { SdkConfigModal } from '../components/SdkConfigModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { TcsBoard } from '../types/circuit';

// The sdkconfig checkbox for PSRAM is on by default for every S3 board and saves with the project, and the engine has no PSRAM
// at all. These tests hold the claim honest in both directions: the UI says so where the checkbox is, the ledger row it points at
// exists, and the inert state is pinned so wiring it has to flip a test on purpose instead of quietly becoming true.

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
  it('the sdkconfig modal says PSRAM is not simulated, where the checkbox is, and names the gap', () => {
    const boardDef = getBoardDefinition('esp32-s3');
    const board = { id: 'b1', boardKind: 'esp32-s3', x: 100, y: 100 } as unknown as TcsBoard;
    const html = renderToStaticMarkup(React.createElement(SdkConfigModal, { board, boardDef, onSave: () => {}, onClose: () => {} }));
    expect(html).toContain('CONFIG_SPIRAM_SUPPORT');
    expect(html).toMatch(/Not simulated yet/);
    expect(html).toContain('mcu-psram-not-simulated');
  });

  it('the gap it points at exists, is open, and states the three facts it was found with', () => {
    const row = gaps().find((g) => g.id === 'mcu-psram-not-simulated');
    expect(row, 'the modal points at a row that must exist').toBeTruthy();
    expect(row!.status).toBe('open');
    expect(row!.summary).toContain('psramMb 0');
    expect(row!.summary).toContain('PSRAM size does not match the kind');
    expect(row!.summary).toMatch(/no consumer/);
  });

  it('pins the current state: the option is inert and the engine has no PSRAM on any kind', () => {
    // The three references that exist today. Wiring psramEnabled into the engine must change this test on purpose, and the
    // ledger row is closed in the same commit.
    const offenders = walk(path.join(root, 'src'))
      .filter((f) => /psramEnabled/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(root, f).split(path.sep).join('/'))
      .sort();
    expect(offenders).toEqual(['src/catalog/mcuCatalog.ts', 'src/components/SdkConfigModal.tsx', 'src/types/circuit.ts']);
    const kinds = fs.readFileSync(path.join(root, 'src/simulation/esp32sim/engineKinds.ts'), 'utf8');
    for (const kind of ["'esp32-s3'", "'esp32-devkit-v1'"]) {
      const line = kinds.split('\n').find((l) => l.includes(kind) && l.includes('psramMb'))!;
      expect(line, `${kind} tuple`).toContain('psramMb: 0');
    }
  });
});
