// @vitest-environment jsdom
// "Send to real board" opened the Flash Real Hardware modal for a board nothing defines and presented it as a real
// Arduino: a language, a toolchain protocol and a flash capacity, none of which exist. Board Options did the same with a
// full spec sheet of zeros, and the build report divided by a capacity of zero through Math.max(1, total). Each case
// here fails if its gate is removed.
import { describe, expect, it } from 'vitest';
import React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { BoardOptionsModal, WebSerialFlashModal } from '../components/EditorExtraModals';
import { HexUploadModal } from '../components/HexUploadModal';
import { getBoardDefinition, unknownBoardKindMessage } from '../catalog/mcuCatalog';
import { buildReport } from '../services/buildReport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const boardFor = (kind: string) => ({
  id: 'b1',
  boardKind: kind,
  languageMode: 'arduino',
  serialBaudRate: 115200,
}) as never;

const mountFlash = (kind: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <WebSerialFlashModal board={boardFor(kind)} boardDef={getBoardDefinition(kind)} onClose={() => {}} />,
  ));
  return host;
};

const mountUploader = (kind: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <HexUploadModal board={boardFor(kind)} boardDef={getBoardDefinition(kind)} onFlashFirmware={() => {}} onClose={() => {}} />,
  ));
  return host;
};

const mountOptions = (kind: string) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  act(() => createRoot(host).render(
    <BoardOptionsModal
      board={boardFor(kind)}
      boardDef={getBoardDefinition(kind)}
      canDelete
      lang="en"
      onUpdateBoard={() => {}}
      onOpenSdkConfig={() => {}}
      onOpenHexUpload={() => {}}
      onDeleteBoard={() => {}}
      onClose={() => {}}
    />,
  ));
  return host;
};

describe('the Flash Real Hardware modal', () => {
  it('refuses a board nothing defines instead of naming a language, a protocol and a capacity', () => {
    const host = mountFlash('no-such-board');
    const text = host.textContent ?? '';
    expect(text, 'the refusal is the same sentence the rest of the app shows').toContain(
      unknownBoardKindMessage('no-such-board'),
    );
    expect(text, 'no toolchain protocol is named').not.toContain('Toolchain protocol');
    expect(text, 'no language is claimed').not.toContain('ARDUINO');
    expect(text, 'no flash capacity is claimed').not.toContain('Flash:');
    expect(text, 'no baud rate is offered for a link that does not exist').not.toContain('baud');
    const buttons = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(buttons.some((b) => /Connect USB & Flash/.test(b)), 'no button offers to flash it').toBe(false);
    expect(host.querySelectorAll('select').length, 'no baud select either').toBe(0);
    host.remove();
  });

  it('still offers the real flash path for a board that has one', () => {
    const host = mountFlash('arduino-uno');
    const text = host.textContent ?? '';
    expect(text).toContain('Toolchain protocol:');
    expect(text).toContain('Mode: ARDUINO');
    expect(text).toContain('Flash: 32 KB');
    expect(text).toContain('460800 baud');
    const buttons = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(buttons.some((b) => /Connect USB & Flash/.test(b))).toBe(true);
    expect(text).not.toContain(unknownBoardKindMessage('no-such-board'));
    host.remove();
  });
});

describe('Board Options', () => {
  it('refuses a board nothing defines and prints no spec sheet of zeros', () => {
    const host = mountOptions('no-such-board');
    const text = host.textContent ?? '';
    expect(text).toContain(unknownBoardKindMessage('no-such-board'));
    for (const claim of ['0 MHz', '0 KB', '0 V', 'unknown · unknown']) {
      expect(text, `the spec sheet must not be rendered: ${claim}`).not.toContain(claim);
    }
    expect(text, 'the language control is replaced by the refusal sentence').toContain('Board not found: no language runs on it');
    expect(host.querySelectorAll('select').length, 'no control that configures a board is drawn').toBe(0);
    expect(text, 'and no baud rate is offered').not.toContain('baud');
    expect(text, 'no firmware uploader is offered').not.toContain('Flash .HEX');
    expect([...host.querySelectorAll('button')].some((b) => /Flash \.HEX/.test(b.textContent ?? '')), 'and no button for it').toBe(false);
    host.remove();
  });

  it('still prints the spec sheet for a board that has one', () => {
    const host = mountOptions('arduino-uno');
    const text = host.textContent ?? '';
    expect(text).toContain('16 MHz');
    expect(text).toContain('32 KB');
    expect(host.querySelectorAll('select').length, 'the language and baud selects are both there').toBe(2);
    expect(text, 'a board that has firmware support keeps its uploader').toContain('Flash .HEX');
    expect(text).not.toContain(unknownBoardKindMessage('no-such-board'));
    host.remove();
  });
});

describe('the build report', () => {
  const report = (flashKb: number, totalBytes: number) =>
    buildReport({
      projectName: 'p',
      now: new Date(0),
      components: 0,
      wires: 0,
      faults: [],
      boards: [{
        id: 'b1',
        name: 'board',
        family: 'avr8',
        languageMode: 'hex',
        flashKb,
        ramKb: 2,
        files: [],
        firmwareBinary: { fileName: 'fw.bin', totalBytes, format: 'bin' },
      }],
    }).lines.filter((l) => l.includes('Loaded fw.bin'));

  it('prints no percentage against a capacity of zero', () => {
    const [line] = report(0, 1240);
    expect(line).toContain('1240 / 0 bytes');
    expect(line, 'no share of a capacity that does not exist').not.toContain('%');
  });

  it('still prints the percentage against a real capacity', () => {
    const [line] = report(32, 1240);
    expect(line).toContain('1240 / 32768 bytes');
    expect(line).toMatch(/\(\d+\.\d%\)/);
  });
});

describe('the firmware uploader', () => {
  it('refuses a board nothing defines and offers no file input', () => {
    const host = mountUploader('no-such-board');
    const text = host.textContent ?? '';
    expect(text, 'the refusal is the same sentence').toContain(unknownBoardKindMessage('no-such-board'));
    expect(host.querySelectorAll('input[type="file"]').length, 'no drop zone').toBe(0);
    const buttons = [...host.querySelectorAll('button')].map((b) => b.textContent?.trim() ?? '');
    expect(buttons.some((b) => /Flash Firmware/.test(b)), 'no button offers to flash it').toBe(false);
    host.remove();
  });

  it('still takes a file for a board that has one', () => {
    const host = mountUploader('arduino-uno');
    expect(host.querySelectorAll('input[type="file"]').length, 'the drop zone is there').toBe(1);
    expect(host.textContent ?? '').not.toContain(unknownBoardKindMessage('no-such-board'));
    host.remove();
  });
});
