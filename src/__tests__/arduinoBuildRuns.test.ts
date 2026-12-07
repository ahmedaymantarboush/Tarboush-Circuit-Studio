// @vitest-environment node
// The whole chain in one test, the same path the app takes: build a real Blink sketch with arduino-cli, parse the hex it
// returns with parseIntelHex, and run that image on Avr8HexRunner for the Uno. Then count D13 transitions over a fixed
// window: if the sketch executes, the pin must change state at the rate Blink's delay(500) pair sets.
//
// Needs a real arduino-cli with the arduino:avr core. Point STUDIO_TOOL_ARDUINO_CLI at it, or have it on PATH. Without
// one the test skips and says so: a skip here is not a pass, and the run that counts is the one that reports numbers.
import { describe, expect, it } from 'vitest';
import { describeAllowedSkip } from './helpers/engineRequired';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runArduinoBuild, arduinoInfo } from '../../server/arduinoBuild.mjs';
import { parseIntelHex } from '../simulation/firmwareParsers';
import { Avr8HexRunner } from '../simulation/mcuEmulators';
import { getBoardDefinition } from '../catalog/mcuCatalog';
import type { PeripheralBusCallbacks } from '../simulation/cPythonRuntime';

// The allowlist entry for this file names STUDIO_TOOL_ARDUINO_CLI; resolveTool honours it, and it is how a machine with
// the toolchain somewhere other than PATH runs the build half.
const cliOverride = process.env.STUDIO_TOOL_ARDUINO_CLI;
void cliOverride;

const BLINK = `void setup() {
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  delay(500);
  digitalWrite(13, LOW);
  delay(500);
}
`;

// The build half needs a real toolchain, so it goes through the one allowlisted way a file may skip here; the control
// below needs nothing and runs everywhere, which is the point of it.
describeAllowedSkip('arduinoBuildRuns')('a built Blink image runs on the AVR engine', () => {
  it('toggles D13 on Avr8HexRunner at Blink\'s rate, with both levels seen', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'arduino-run-'));
    const projects = path.join(root, 'Projects');
    fs.mkdirSync(projects, { recursive: true });

    // 1. the build, through the same server module the /arduino/build route calls
    const built = await runArduinoBuild(root, projects, { fqbn: 'arduino:avr:uno', sketchName: 'Blink.ino', sketchText: BLINK }, {});
    expect(built.ok).toBe(true);
    expect(built.hex).toBeTruthy();

    // 2. the hex text the toolchain produced, parsed the way the uploader parses it
    const hexText = Buffer.from(built.hex!.bytesBase64, 'base64').toString('utf8');
    const parsed = parseIntelHex(hexText, built.hex!.fileName);
    expect(parsed.valid).toBe(true);
    expect(parsed.info.blocks.length).toBeGreaterThan(0);

    // 3. the app's own AVR runner, on the Uno definition
    const def = getBoardDefinition('arduino-uno', [], undefined);
    const board = { id: 'uno', boardKind: 'arduino-uno', firmwareBinary: parsed.info } as never;
    const callbacks = {
      onSerialOut: () => {},
      onProtocolEvent: () => {},
      readPinVoltage: () => 0,
    } as unknown as PeripheralBusCallbacks;
    const runner = new Avr8HexRunner(board, def, parsed.info, callbacks);

    // 4. two simulated seconds, one millisecond at a time, watching D13
    const key = 'uno:D13';
    const levels: boolean[] = [];
    for (let ms = 0; ms < 2000; ms++) {
      runner.step(1);
      const drive = runner.getPinDrives()[key];
      if (drive) levels.push(drive.digitalHigh);
    }
    expect(levels.length).toBeGreaterThan(1500); // the pin is being reported at all
    let transitions = 0;
    for (let i = 1; i < levels.length; i++) if (levels[i] !== levels[i - 1]) transitions++;
    const sawHigh = levels.includes(true);
    const sawLow = levels.includes(false);

    // Blink's 500 ms high + 500 ms low is one period with two edges per second: about four in two seconds.
    expect(sawHigh && sawLow).toBe(true);
    expect(transitions).toBeGreaterThanOrEqual(3);
    expect(transitions).toBeLessThanOrEqual(6);
    // printed so a run that is quoted carries its own numbers
    console.log(`hex ${built.hex!.size} bytes, sha256 ${built.hex!.sha256.slice(0, 16)}, window 2000 ms, D13 transitions ${transitions}, levels seen high=${sawHigh} low=${sawLow}`);
  }, 120_000);

});

// The controls: the same measurement over two hand-built images, neither of which needs a toolchain. The erased image
// must count nothing; the toggling image must count something. Either one alone is worthless - an erased image, an
// all-zeros image, a one-byte image and a zero-byte image all give levels 1000, transitions 0, because syncPortPins
// writes a drive for every pin of the port on every step whether or not the CPU ran anything. A zero count is
// therefore reachable without the counter ever moving, and only the pair shows that it can move.
describe('the AVR run controls', () => {
  it('counts no D13 transitions for an erased image, so a count above is not noise', () => {
    const def = getBoardDefinition('arduino-uno', [], undefined);
    const blocks = [{ address: 0, data: new Uint8Array(2048).fill(0xff) }];
    const info = { format: 'bin', fileName: 'erased.bin', baseAddress: 0, totalBytes: 2048, entryPoint: 0, blocks, bytes: blocks[0].data, checksumValid: true, archHint: 'AVR8' } as never;
    const board = { id: 'uno', boardKind: 'arduino-uno', firmwareBinary: info } as never;
    const callbacks = { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as unknown as PeripheralBusCallbacks;
    const runner = new Avr8HexRunner(board, def, info, callbacks);
    const levels: boolean[] = [];
    for (let ms = 0; ms < 1000; ms++) {
      runner.step(1);
      const drive = runner.getPinDrives()['uno:D13'];
      if (drive) levels.push(drive.digitalHigh);
    }
    let transitions = 0;
    for (let i = 1; i < levels.length; i++) if (levels[i] !== levels[i - 1]) transitions++;
    // The pin has to be reported at all before its emptiness means anything. This is not on its own proof that the
    // counter works: a zero-byte image passes it too. The toggling control below is what proves that.
    expect(levels.length).toBeGreaterThan(0);
    expect(transitions).toBe(0);
  });

  // 26 bytes, decoded here rather than trusted, so the image and the instruction list can be checked against each other:
  //   00 e2        ldi  r16, 0x20      DDRB bit 5 is an output
  //   04 b9        out  0x04, r16      DDRB = r16
  //   80 ea        ldi  r24, 0xA0      \
  //   9f e0        ldi  r25, 0x0F       > r25:r24 = 4000
  //   01 97        sbiw r24, 1         \
  //   f1 f7        brne .-2             > 4000 iterations, 4 cycles each: about 1 ms at 16 MHz
  //   2d 9a        sbi  0x05, 5        PORTB bit 5 high
  //   80 ea 9f e0 01 97 f1 f7           the same delay
  //   2d 98        cbi  0x05, 5        PORTB bit 5 low
  //   f5 cf        rjmp .-11           back to the first delay
  it('counts D13 toggling for a hand-built image, so the counter is proved able to move without a toolchain', () => {
    const def = getBoardDefinition('arduino-uno', [], undefined);
    const code = Uint8Array.from([
      0x00, 0xe2, 0x04, 0xb9, 0x80, 0xea, 0x9f, 0xe0, 0x01, 0x97, 0xf1, 0xf7,
      0x2d, 0x9a, 0x80, 0xea, 0x9f, 0xe0, 0x01, 0x97, 0xf1, 0xf7, 0x2d, 0x98, 0xf5, 0xcf,
    ]);
    expect(code.length).toBe(26);
    const blocks = [{ address: 0, data: code }];
    const info = { format: 'bin', fileName: 'toggle.bin', baseAddress: 0, totalBytes: code.length, entryPoint: 0, blocks, bytes: code, checksumValid: true, archHint: 'AVR8' } as never;
    const board = { id: 'uno', boardKind: 'arduino-uno', firmwareBinary: info } as never;
    const callbacks = { onSerialOut: () => {}, onProtocolEvent: () => {}, readPinVoltage: () => 0 } as unknown as PeripheralBusCallbacks;
    const runner = new Avr8HexRunner(board, def, info, callbacks);
    const levels: boolean[] = [];
    for (let ms = 0; ms < 200; ms++) {
      runner.step(1);
      const drive = runner.getPinDrives()['uno:D13'];
      if (drive) levels.push(drive.digitalHigh);
    }
    let transitions = 0;
    for (let i = 1; i < levels.length; i++) if (levels[i] !== levels[i - 1]) transitions++;
    expect(levels.length).toBe(200);
    expect(levels).toContain(true);
    expect(levels).toContain(false);
    // the pin is high one sample in, and it keeps toggling for the whole window
    expect(levels.indexOf(true)).toBeLessThanOrEqual(5);
    expect(transitions).toBeGreaterThanOrEqual(150);
    console.log(`hand-built 26-byte image, window 200 ms, D13 transitions ${transitions}, levels high ${levels.filter((l) => l).length}, first high at sample ${levels.indexOf(true)}`);
  });
});
