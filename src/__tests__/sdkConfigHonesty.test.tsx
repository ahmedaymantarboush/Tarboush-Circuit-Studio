// The sdkconfig panel: three of its options reach the engine, and every other one says, in the element beside it, that it
// does not. The list below is the promise, and it is held against what the panel hands to onSave, so a field added without
// one of the two hooks fails here instead of shipping as a control that reads like an effect it does not have.
import { describe, expect, it } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { SdkConfigModal } from '../components/SdkConfigModal';
import { MCU_CATALOG } from '../catalog/mcuCatalog';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Fields whose value a consumer outside the modal actually reads: cPythonRuntime reads cpuFreqMhz and flashSizeMb,
// workerPool reads cpuFreqMhz and psramEnabled.
const ENGINE_READS = ['cpuFreqMhz', 'flashSizeMb', 'psramEnabled', 'target'];

const NOT_READ: Record<string, string> = {
  freeRtosHz:
    "Not read: the engine's tick count is its own clock, one tick per simulated millisecond, so this value changes nothing.",
  logLevel:
    "Not read: the simulator prints the sketch's ESP_LOG calls as they run, and an Arduino build sets its own level (CORE_DEBUG_LEVEL), so this value changes nothing.",
  wifiEnabled: 'Not read: the engine models Wi-Fi whenever the sketch starts it, so unticking this changes nothing.',
  bleEnabled: 'Not read: the engine models BLE whenever the sketch starts it, so unticking this changes nothing.',
  stackSizeBytes: 'Not read: the engine does not model per-task stack sizes, so this value changes nothing.',
};

const PANEL =
  'The engine reads four of these: CPU frequency, PSRAM, flash size and the target (it prints it in the ESP-ROM boot banner). The other five are saved with the project and do not change what the engine runs; each one says so where it sits.';

// The target is read (the ESP-ROM banner) and follows the board, so its note is a read note with its own whole sentence.
const TARGET_NOTE =
  "Follows the board: the target comes from the board's own kind, so it is shown here and cannot be edited. The engine prints it in the ESP-ROM boot banner.";

const squash = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

function open(kind: string, savedConfig?: Record<string, unknown>) {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const saved: any[] = [];
  const def = (MCU_CATALOG as any[]).find((d) => d.kind === kind);
  act(() =>
    root.render(
      <SdkConfigModal
        board={{ id: 'b', sdkConfig: savedConfig } as any}
        boardDef={def}
        onSave={(_id: string, c: any) => saved.push(c)}
        onClose={() => {}}
      />,
    ),
  );
  const save = () => {
    const b = Array.from(host.querySelectorAll('button')).find((x) => /Apply sdkconfig/.test(x.textContent ?? '')) as HTMLButtonElement;
    act(() => {
      b.click();
    });
    return saved;
  };
  return { host, save };
}

describe('the sdkconfig panel says what the engine reads', () => {
  for (const kind of ['esp32-s3', 'esp32-devkit-v1']) {
    it(`${kind}: one hook per saved field, the engine-read three and the six that say they are not read, nothing else`, () => {
      const { host, save } = open(kind);
      const saved = save();
      expect(saved, 'the panel saves its config').toHaveLength(1);
      const read = Array.from(host.querySelectorAll('[data-sdk-read]')).map((e) => e.getAttribute('data-sdk-read')!);
      const notRead = Array.from(host.querySelectorAll('[data-sdk-notread]')).map((e) => e.getAttribute('data-sdk-notread')!);
      expect(read.sort(), 'the engine-read fields').toEqual([...ENGINE_READS].sort());
      expect(notRead.sort(), 'the fields that say they are not read').toEqual(Object.keys(NOT_READ).sort());
      expect([...read, ...notRead].sort(), 'every saved field is one or the other').toEqual(Object.keys(saved[0]).sort());
      expect(read.filter((k) => notRead.includes(k)), 'no field claims both').toEqual([]);
    });

    it(`${kind}: each not-read control carries its whole sentence in its own element`, () => {
      const { host } = open(kind);
      for (const [field, sentence] of Object.entries(NOT_READ)) {
        const el = host.querySelector(`[data-sdk-notread="${field}"]`);
        expect(el, `${field} says why it is not read`).not.toBeNull();
        expect(squash(el!.textContent), `${field}`).toBe(sentence);
      }
    });

    it(`${kind}: the panel says once which three it reads`, () => {
      const { host } = open(kind);
      expect(squash(host.querySelector('[data-sdk-panel="reads"]')?.textContent)).toBe(PANEL);
    });
  }


  // The reviewer's finding, as a case: a project that saved a target disagreeing with its board. The box used to show the
  // saved value read-only under a sentence claiming it came from the board, and saving wrote it back. Now the box shows the
  // board's own target, the sentence says what will happen to the saved one, and the write happens at save and nowhere
  // else - the third assertion is the one that catches the write moving into an effect on open, which is where it belongs
  // to nobody.
  it("a project that saved a different target shows the board's own, says so, and is not written until save", () => {
    const board: any = { id: 'b', sdkConfig: { target: 'esp32c6', cpuFreqMhz: 240, flashSizeMb: 4, freeRtosHz: 1000, logLevel: 'INFO', wifiEnabled: true, bleEnabled: false, psramEnabled: true, stackSizeBytes: 4096 } };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const saved: any[] = [];
    const def = (MCU_CATALOG as any[]).find((d) => d.kind === 'esp32-s3');
    act(() =>
      root.render(
        <SdkConfigModal board={board} boardDef={def} onSave={(_id: string, c: any) => saved.push(c)} onClose={() => {}} />,
      ),
    );
    const input = host.querySelector('input.mono') as HTMLInputElement;
    expect(input.value, "the box shows the board's own target, not the saved one").toBe('esp32s3');
    expect(input.readOnly).toBe(true);
    expect(squash(host.querySelector('[data-sdk-read="target"]')?.textContent)).toBe(
      `${TARGET_NOTE} This project saved 'esp32c6'; saving replaces it with the board's target.`,
    );
    // closing without saving leaves the stored value exactly as it was
    const close = Array.from(host.querySelectorAll('button')).find((b) => /Close/.test(b.textContent ?? '')) as HTMLButtonElement;
    act(() => { close.click(); });
    expect(saved, 'closing saves nothing').toHaveLength(0);
    expect(board.sdkConfig.target, 'and the stored target is untouched').toBe('esp32c6');
    // and saving is the one moment it is written
    const apply = Array.from(host.querySelectorAll('button')).find((b) => /Apply sdkconfig/.test(b.textContent ?? '')) as HTMLButtonElement;
    act(() => { apply.click(); });
    expect(saved).toHaveLength(1);
    expect(saved[0].target).toBe('esp32s3');
  });

  it('the target is shown from the board and cannot be edited', () => {
    const { host, save } = open('esp32-s3');
    const input = host.querySelector('input.mono') as HTMLInputElement;
    expect(input.value, 'the target shown is the board\'s own').toBe('esp32s3');
    expect(input.readOnly).toBe(true);
    // Typing into it changes nothing: the value handed to onSave is still the board's own target.
    act(() => {
      input.value = 'esp32c6';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const saved = save();
    expect(saved[0].target).toBe('esp32s3');
  });
});
