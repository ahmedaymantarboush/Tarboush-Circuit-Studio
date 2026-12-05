// A supplied image the board will refuse is told so in the panel, next to the file, before anything is flashed - and the
// flash button says it cannot rather than letting the user flash and then wonder. The sentence is whatever the board's own
// validator returns, whichever rule fired: the chip-id rule, or the flash-mapped segment rule the engine boots by.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { HexUploadModal } from '../components/HexUploadModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { parseRawBinary } from '../simulation/firmwareParsers';
import { appImg } from './helpers/espImage';
import { mergedImage } from './helpers/mergedFixture';
import { KIND_TUPLES } from '../simulation/esp32sim/engineKinds';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

/** appImg with its segment load address moved, so the same well-formed image can be put on either side of the page rule. */
const appAt = (chipId: number, loadAddr: number): Uint8Array => {
  const a = appImg(chipId);
  a[24] = loadAddr & 0xff; a[25] = (loadAddr >>> 8) & 0xff; a[26] = (loadAddr >>> 16) & 0xff; a[27] = (loadAddr >>> 24) & 0xff;
  return a;
};

const render = (kind: string, bytes?: Uint8Array) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const def = getBoardDefinition(kind, [], undefined);
  const firmwareBinary = bytes ? parseRawBinary(bytes, 'loaded.bin').info : undefined;
  act(() => root.render(<HexUploadModal board={{ id: 'b', firmwareBinary } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} />));
  const flash = [...host.querySelectorAll('button')].find((b) => /Flash Firmware|Cannot flash/.test(b.textContent ?? ''))!;
  return { host, flash };
};
const refusal = (host: HTMLElement) => host.querySelector('[data-testid="image-refusal"]')?.textContent ?? null;

describe('a supplied image the board will refuse is refused in the panel', () => {
  it('says so next to the file, in the validator sentence, and the flash button will not do it', () => {
    // an S3 app image (chip id 9) loaded on an ESP32-C3 board, which needs chip id 5
    const { host, flash } = render('esp32-c3', appAt(9, 0x42000020));
    const text = refusal(host);
    expect(text).toContain('This image will not run on');
    expect(text).toContain('chip id 9');
    // one sentence out of two pieces joins with a colon, so it reads correctly whatever the reason starts with
    expect(text).toMatch(/will not run on ESP32-C3: \S/);
    expect(flash.disabled).toBe(true);
    expect(flash.textContent).toContain('Cannot flash');
    // the parse banner above it must not go on calling the same bytes a valid firmware image
    expect(host.textContent).not.toContain('Valid Firmware Image');
    expect(host.textContent).toContain('not valid for this board');
  });

  it('shows the flash-mapped segment refusal, not just the chip-id one, through the same block', () => {
    // chip id 5 on a C3, but its segment sits at 0x42000000 while its bytes start at 0x20 in the file: the engine will not
    // map it, and the panel has to say that in the same place it says everything else the validator says
    const { host, flash } = render('esp32-c3', appAt(5, 0x42000000));
    const text = refusal(host);
    expect(text).toContain('This image will not run on ESP32-C3:');
    expect(text).toMatch(/0x42000000/);
    expect(text).not.toContain('chip id');
    expect(flash.disabled).toBe(true);
  });

  it('says nothing about an image the board accepts, and flashing stays available', () => {
    const { host, flash } = render('esp32-c3', appAt(5, 0x42000020));
    expect(refusal(host)).toBeNull();
    expect(flash.disabled).toBe(false);
    expect(flash.textContent).toContain('Flash Firmware to');
    expect(host.textContent).toContain('Valid Firmware Image');
  });

  it('refuses a merged flash image on the board that takes a single app image', () => {
    const { host, flash } = render('esp32-c3', mergedImage(KIND_TUPLES['esp32-s3']));
    expect(refusal(host)).toContain('This image will not run on');
    expect(flash.disabled).toBe(true);
  });

  it('does not accuse the sample the dialog opened with, which the user did not load', () => {
    // the C3 keeps its sample; opening the dialog must not put a refusal in front of the user for it
    const { host, flash } = render('esp32-c3');
    expect(host.textContent).toContain('ESP32-C3 GPIO2 Blink');
    expect(refusal(host)).toBeNull();
    expect(flash.disabled).toBe(false);
  });

  it('reads correctly beside the no-built-in-sample copy on a board that has none', () => {
    // the S3 has no sample now, so its panel says so; that sentence is about samples, and the refusal under it is about the
    // file the user loaded. Both are true at once and neither contradicts the other.
    const { host } = render('esp32-s3', appAt(5, 0x42000020));
    const noSample = host.querySelector('[data-testid="no-sample-for-board"]')?.textContent ?? '';
    expect(noSample).toContain('There is no built-in sample for ESP32-S3');
    expect(noSample).not.toContain('will not run');
    expect(refusal(host)).toContain('This image will not run on ESP32-S3:');
  });
});
