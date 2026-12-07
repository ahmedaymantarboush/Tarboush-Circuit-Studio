// A supplied image the board will refuse is told so in the panel, next to the file, before anything is flashed - and the
// flash button says it cannot rather than letting the user flash and then wonder. The sentence is whatever the board's own
// validator returns, whichever rule fired: the chip-id rule, or the flash-mapped segment rule the engine boots by.
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { HexUploadModal } from '../components/HexUploadModal';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import { CHIP_REFUSAL_EN, validateEsp32Image } from '../simulation/esp32sim/engineSelect';
import { parseRawBinary, encodeIntelHex, autoParseFirmwareBytes } from '../simulation/firmwareParsers';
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
    // an ESP32-S3 app image loaded on an ESP32-C3 board: both chips are named, not numbered
    const { host, flash } = render('esp32-c3', appAt(9, 0x42000020));
    const text = refusal(host);
    expect(text).toContain('This image will not run on');
    // measured against the validator's own template, not against a copy of the sentence
    expect(text).toContain(CHIP_REFUSAL_EN.replace('{gotName}', 'ESP32-S3').replace('{wantName}', 'ESP32-C3'));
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

  it('words the chip-id refusal in Arabic with both chips named', () => {
    // the validator hands over a code and its params; the dialog words the sentence, so the Arabic dialog does not carry an
    // English clause in the middle of an Arabic sentence. The two chip ids stay digits, inside isolates.
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const def = getBoardDefinition('esp32-c3', [], undefined);
    const firmwareBinary = parseRawBinary(appAt(9, 0x42000020), 'loaded.bin').info;
    act(() => root.render(<HexUploadModal board={{ id: 'b', firmwareBinary } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang="AR" />));
    const text = host.querySelector('[data-testid="image-refusal"]')?.textContent ?? '';
    // the chips are named, not numbered: a reader cannot act on "chip id 9", and the panel beside this box already says
    // ESP32-S3 for the same image
    expect(text).toContain('\u2066ESP32-S3\u2069');
    expect(text).toContain('\u2066ESP32-C3\u2069');
    expect(text).not.toContain('chip id');
    // an id outside the engine's table has no name, so it falls back to the id and the sentence still reads
    const host2 = document.createElement('div');
    document.body.appendChild(host2);
    const unknown = parseRawBinary(appAt(42, 0x42000020), 'loaded.bin').info;
    act(() => createRoot(host2).render(<HexUploadModal board={{ id: 'b', firmwareBinary: unknown } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang="AR" />));
    const text2 = host2.querySelector('[data-testid="image-refusal"]')?.textContent ?? '';
    expect(text2).toContain('\u206642\u2069');
    expect(text2).toContain('\u2066ESP32-C3\u2069');
  });

  it('carries a code only on the refusal that has one, measured on the check object', () => {
    // the additive claim, as a fact rather than a reading: a refusal with no code must not carry the key at all, so a later
    // reader can test for the key instead of its value
    const def = getBoardDefinition('esp32-c3', [], undefined);
    const noCode = validateEsp32Image(parseRawBinary(appAt(5, 0x42000000), 'loaded.bin').info, def);
    expect(noCode.ok).toBe(false);
    if (noCode.ok) return;
    expect('code' in noCode).toBe(false);
    const withCode = validateEsp32Image(parseRawBinary(appAt(9, 0x42000020), 'loaded.bin').info, def);
    expect(withCode.ok).toBe(false);
    if (withCode.ok) return;
    expect('code' in withCode).toBe(true);
    expect(withCode.code).toBe('chip-id');
  });

  it('words the wrong-file-type refusal in Arabic for a board that takes an app image', () => {
    // a .hex loaded on an ESP32-C3: the sentence is ours, so it is worded, and the .bin the user should upload instead is named
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const def = getBoardDefinition('esp32-c3', [], undefined);
    const hexText = encodeIntelHex([{ address: 0x42000020, data: [1, 2, 3, 4] }]);
    const parsed = autoParseFirmwareBytes(new TextEncoder().encode(hexText), 'blink.hex');
    act(() => root.render(<HexUploadModal board={{ id: 'b', firmwareBinary: parsed.info } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang="AR" />));
    const text = host.querySelector('[data-testid="image-refusal"]')?.textContent ?? '';
    expect(text).toContain('مش صورة فلاش');
    expect(text).toContain('.bin');
    expect(text).not.toContain('is for AVR-style and ARM boards');
  });

  it('words the sample-refusal line through the same resolver, and keeps the validator sentence when there is no code', () => {
    // a classic ESP32 takes a merged image, so the .hex sample meant for it is refused with a sentence that has no code yet;
    // the line must still read as a sentence, in the Arabic template, with the validator's own words where the clause goes
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const def = getBoardDefinition('esp32-devkit-v1', [], undefined);
    act(() => root.render(<HexUploadModal board={{ id: 'b' } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang="AR" />));
    const line = host.querySelector('[data-testid="sample-refusal"]')?.textContent ?? '';
    expect(line).toContain('مش معروض');
    expect(line).toMatch(/Intel HEX|not a \.bin/);
  });

  it('never gives a merged-image board the app-image instruction', () => {
    // The most expensive mistake in this file: a merged board told to upload an app image. If the merged guard in
    // validateEsp32Image is ever removed, this board receives file-ihex and the Arabic dialog tells it the wrong thing.
    const def = getBoardDefinition('esp32-devkit-v1', [], undefined);
    const hexText = encodeIntelHex([{ address: 0x1000, data: [1, 2, 3, 4] }]);
    const parsed = autoParseFirmwareBytes(new TextEncoder().encode(hexText), 'blink.hex');
    // the sentence first: a wrong instruction on screen is the harm, so that is what has to fail first
    const host = document.createElement('div');
    document.body.appendChild(host);
    act(() => createRoot(host).render(<HexUploadModal board={{ id: 'b', firmwareBinary: parsed.info } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang="AR" />));
    const text = host.querySelector('[data-testid="image-refusal"]')?.textContent ?? '';
    expect(text).toContain('Upload a merged flash image');
    // the app-image sentence in Arabic, which is what this board would be shown if it received a code
    expect(text).not.toContain('ارفع صورة تطبيق');

    // and then the shape that makes it so
    const check = validateEsp32Image(parsed.info, def);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect('code' in check).toBe(false);
  });

  it('pins the English and the isolates of the .hex refusal, and tells file-ihex from file-other', () => {
    const def = getBoardDefinition('esp32-c3', [], undefined);
    const hexText = encodeIntelHex([{ address: 0x42000020, data: [1, 2, 3, 4] }]);
    const parsed = autoParseFirmwareBytes(new TextEncoder().encode(hexText), 'blink.hex');
    const render = (lang: string) => {
      const host = document.createElement('div');
      document.body.appendChild(host);
      act(() => createRoot(host).render(<HexUploadModal board={{ id: 'b', firmwareBinary: parsed.info } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} lang={lang} />));
      return host.querySelector('[data-testid="image-refusal"]')?.textContent ?? '';
    };
    // English is the validator's own sentence, character for character
    expect(render('EN')).toContain('an Intel HEX file (.hex) is for AVR-style and ARM boards, not ESP32 flash images. Upload the ESP-IDF app image (.bin) built for this chip.');
    const ar = render('AR');
    // the .hex sentence is the only one that names Intel HEX, so this is what tells file-ihex from file-other
    expect(ar).toContain('Intel HEX');
    // and the Latin names sit inside isolates, as the chip-id clause does
    expect(ar).toContain('\u2066.hex\u2069');
    expect(ar).toContain('\u2066ESP-IDF\u2069');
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

// The two paths a user actually takes: he picks a file on a board that is carrying nothing, and he pastes hex into the box.
// Both set loadedByUser, and without that line the panel would treat his own file as the built-in sample and stay silent -
// which is exactly the failure the row is about, so each case here is checked to fail when the line is removed.
describe('the refusal follows the user, not the seeded state', () => {
  const emptyBoard = (kind: string) => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const def = getBoardDefinition(kind, [], undefined);
    act(() => root.render(<HexUploadModal board={{ id: 'b' } as never} boardDef={def} onFlashFirmware={() => {}} onClose={() => {}} />));
    const flash = [...host.querySelectorAll('button')].find((b) => /Flash Firmware|Cannot flash/.test(b.textContent ?? ''))!;
    return { host, flash };
  };

  it('a file the user picks on a board carrying no firmware is checked and refused', async () => {
    const { host, flash } = emptyBoard('esp32-c3');
    expect(refusal(host)).toBeNull(); // nothing accused before he acts
    const input = host.querySelector('input[type="file"]') as HTMLInputElement;
    const bytes = appAt(9, 0x42000020); // an S3 image on a C3 board
    // jsdom's File has no arrayBuffer(), so the fake carries what the handler actually uses
    const file = { name: 'picked.bin', arrayBuffer: async () => bytes.buffer } as unknown as File;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(refusal(host)).toContain('This image will not run on');
    expect(flash.disabled).toBe(true);
    expect(flash.className).not.toContain('btn-success'); // a refusal must not be painted as a success
    expect(flash.className).toContain('btn-warning'); // and it carries the amber family of the block that explains it
  });

  it('hex the user pastes is checked the same way', async () => {
    const { host } = emptyBoard('esp32-c3');
    const box = host.querySelector('textarea') as HTMLTextAreaElement;
    // the S3 app image as Intel HEX, so the paste path parses a real image rather than a malformed one
    const bytes = appAt(9, 0x42000020);
    const hex = encodeIntelHex([{ address: 0x10000, data: Array.from(bytes) }]);
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      setter.call(box, hex);
      box.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(refusal(host)).toContain('This image will not run on');
  });
});
