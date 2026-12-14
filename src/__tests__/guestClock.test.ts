import { describe, expect, it } from 'vitest';
import { numbers, runSketch, runSketchOneStep } from './helpers/boardSteps';

// The guest clock as a sketch sees it. These are the facts the camera pacing row is built on, and the reason a timing
// test has to drive the runner in small steps: one big step makes the sketch's first millis() read the end of the window.
const DELAY_IN_SETUP = `
void setup() {
  Serial.begin(115200);
  Serial.printf("S=%lu\\n", (unsigned long)millis());
  delay(40);
  Serial.printf("S=%lu\\n", (unsigned long)millis());
}
void loop() {}
`;

const DELAY_IN_LOOP = `
void setup() { Serial.begin(115200); }
void loop() {
  Serial.printf("L=%lu\\n", (unsigned long)millis());
  delay(40);
}
`;

const BUSY_WAIT_IN_LOOP = `
void setup() { Serial.begin(115200); }
void loop() {
  unsigned long t = millis();
  while (millis() - t < 40) {}
  Serial.printf("B=%lu\\n", (unsigned long)millis());
}
`;

describe('guest clock', () => {
  it('advances by exactly the delay across delay() in setup', () => {
    const { out } = runSketch('esp32-cam', DELAY_IN_SETUP, { stepMs: 10, steps: 20 });
    const stamps = numbers(out, 'S');
    expect(stamps).toHaveLength(2);
    expect(stamps[1] - stamps[0]).toBe(40);
  });

  it('advances monotonically across delay() in loop, one pass per delay plus step', () => {
    const { out } = runSketch('esp32-cam', DELAY_IN_LOOP, { stepMs: 10, steps: 20 });
    const stamps = numbers(out, 'L');
    expect(stamps.length).toBeGreaterThan(2);
    expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
    expect(new Set(stamps).size).toBe(stamps.length);
    // 40 ms of delay plus one 10 ms step per pass
    for (let i = 1; i < stamps.length; i++) expect(stamps[i] - stamps[i - 1]).toBe(50);
  });

  it('advances while a sketch busy-waits, and the busy-wait does not hang the runner', () => {
    const { out } = runSketch('esp32-cam', BUSY_WAIT_IN_LOOP, { stepMs: 10, steps: 20 });
    const stamps = numbers(out, 'B');
    // If the spin blocked the runner this would be empty or a single line: the loop never came back.
    expect(stamps.length).toBeGreaterThan(2);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i] - stamps[i - 1]).toBe(50);
  });

  it('one big step makes the sketch read the end of the window, which is why timing tests step in pieces', () => {
    const oneStep = runSketchOneStep('esp32-cam', DELAY_IN_SETUP, 600);
    const stamps = numbers(oneStep.out, 'S');
    // The artefact: setup's first millis() is already the window's end, and the delay has no budget left to return from.
    expect(stamps).toHaveLength(1);
    expect(stamps[0]).toBe(600);

    const stepped = runSketch('esp32-cam', DELAY_IN_SETUP, { stepMs: 10, steps: 60 });
    expect(numbers(stepped.out, 'S')).toHaveLength(2);
  });
});
