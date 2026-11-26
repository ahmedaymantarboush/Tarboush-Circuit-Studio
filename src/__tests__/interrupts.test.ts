// attachInterrupt / ESP-IDF GPIO ISRs: the handler runs when the pin edge happens (polled once per solver frame).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject, TcsWire } from '../types/circuit';

const w = (id: string, a: [string, string], b: [string, string]): TcsWire => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const btn = { id: 'btn', kind: 'pushbutton', x: 300, y: 0, props: { pressed: false } as Record<string, unknown> };

function project(code: string): TcsProject {
  return {
    format: 'tarboush-project', version: 1, exportedAt: '', name: 'Interrupt check', activeBoardId: 'esp',
    boards: [{ id: 'esp', boardKind: 'esp32-s3', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.ino', content: code }] },
    components: [btn],
    wires: [w('a', ['esp', 'GPIO4'], ['btn', 'A']), w('b', ['btn', 'B'], ['esp', 'GND'])],
  };
}
const press = (down: boolean) => { btn.props.pressed = down; };

function run(code: string, script: Array<boolean>) {
  press(false);
  const e = new SimulationEngine(project(code));
  for (let i = 0; i < 3; i++) e.step(20);
  for (const down of script) { press(down); for (let i = 0; i < 3; i++) e.step(20); }
  return (e.getSerialLogs().esp ?? '').split(/\r?\n/).filter(Boolean).pop() ?? '';
}
const SKETCH = (mode: string) => `volatile int hits = 0;
void IRAM_ATTR onEdge() { hits++; }
void setup() { Serial.begin(115200); pinMode(4, INPUT_PULLUP); attachInterrupt(digitalPinToInterrupt(4), onEdge, ${mode}); }
void loop() { Serial.println(hits); delay(20); }`;

describe('attachInterrupt', () => {
  it('FALLING counts presses only (pull-up input goes low on press)', () => {
    expect(run(SKETCH('FALLING'), [true, false, true, false])).toBe('2');
  });
  it('RISING counts releases only', () => {
    expect(run(SKETCH('RISING'), [true, false, true, false])).toBe('2');
    expect(run(SKETCH('RISING'), [true])).toBe('0');
  });
  it('CHANGE counts both edges', () => {
    expect(run(SKETCH('CHANGE'), [true, false, true, false])).toBe('4');
  });
  it('no edge, no call', () => {
    expect(run(SKETCH('CHANGE'), [])).toBe('0');
  });
  it('detachInterrupt stops the handler', () => {
    const code = SKETCH('FALLING').replace('delay(20); }', 'if (hits >= 1) detachInterrupt(digitalPinToInterrupt(4)); delay(20); }');
    expect(run(code, [true, false, true, false])).toBe('1');
  });
  it('ESP-IDF gpio_isr_handler_add with an edge type', () => {
    const code = `volatile int hits = 0;
static void IRAM_ATTR isr(void* arg) { hits++; }
void setup() { Serial.begin(115200); gpio_set_direction(4, GPIO_MODE_INPUT); gpio_set_pull_mode(4, GPIO_PULLUP_ONLY); gpio_set_intr_type(4, GPIO_INTR_NEGEDGE); gpio_install_isr_service(0); gpio_isr_handler_add(4, isr, NULL); }
void loop() { Serial.println(hits); delay(20); }`;
    expect(run(code, [true, false, true, false])).toBe('2');
  });
  it('the unsupported-call notice does not fire for interrupt helpers', () => {
    press(false);
    const e = new SimulationEngine(project(SKETCH('CHANGE').replace('delay(20); }', 'noInterrupts(); interrupts(); delay(20); }')));
    for (let i = 0; i < 5; i++) e.step(20);
    expect(e.getProtocolEvents().filter((x) => x.bus === 'Sim')).toHaveLength(0);
  });
});

describe('level interrupts (once per solver frame while the level holds)', () => {
  it('ONLOW fires only while the pull-up input is held low', () => {
    expect(Number(run(SKETCH('ONLOW'), []))).toBe(0);
    const held = Number(run(SKETCH('ONLOW'), [true]));
    expect(Number(run(SKETCH('ONLOW'), [true, true]))).toBeGreaterThan(held);
    expect(Number(run(SKETCH('ONLOW'), [true, false, false]))).toBe(Number(run(SKETCH('ONLOW'), [true, false])));
    expect(held).toBeGreaterThan(0);
  });
  it('ONHIGH fires while the pull-up input idles high, and stops while pressed', () => {
    expect(Number(run(SKETCH('ONHIGH'), []))).toBeGreaterThanOrEqual(2);
    const idle = Number(run(SKETCH('ONHIGH'), [true]));
    expect(Number(run(SKETCH('ONHIGH'), [true, true]))).toBe(idle);
  });
  it('IDF LOW_LEVEL type through gpio_set_intr_type', () => {
    const code = `volatile int hits = 0;
static void IRAM_ATTR isr(void* arg) { hits++; }
void setup() { Serial.begin(115200); gpio_set_direction(4, GPIO_MODE_INPUT); gpio_set_pull_mode(4, GPIO_PULLUP_ONLY); gpio_set_intr_type(4, GPIO_INTR_LOW_LEVEL); gpio_install_isr_service(0); gpio_isr_handler_add(4, isr, NULL); }
void loop() { Serial.println(hits); delay(20); }`;
    expect(Number(run(code, []))).toBe(0);
    expect(Number(run(code, [true, true]))).toBeGreaterThan(Number(run(code, [true])));
  });
});

describe('level interrupt corner cases', () => {
  it('the wake-up variants ONLOW_WE and ONHIGH_WE act as level interrupts', () => {
    expect(Number(run(SKETCH('ONLOW_WE'), [true, true]))).toBeGreaterThan(Number(run(SKETCH('ONLOW_WE'), [true])));
    expect(Number(run(SKETCH('ONLOW_WE'), []))).toBe(0);
    expect(Number(run(SKETCH('ONHIGH_WE'), []))).toBeGreaterThanOrEqual(2);
  });
  it('gpio_set_intr_type after gpio_isr_handler_add switches the live handler to a level type', () => {
    const code = `volatile int hits = 0;
static void IRAM_ATTR isr(void* arg) { hits++; }
void setup() { Serial.begin(115200); gpio_set_direction(4, GPIO_MODE_INPUT); gpio_set_pull_mode(4, GPIO_PULLUP_ONLY); gpio_install_isr_service(0); gpio_isr_handler_add(4, isr, NULL); gpio_set_intr_type(4, GPIO_INTR_HIGH_LEVEL); }
void loop() { Serial.println(hits); delay(20); }`;
    expect(Number(run(code, []))).toBeGreaterThanOrEqual(2);
  });
  it('gpio_isr_handler_add picks up a level type set before it', () => {
    const code = `volatile int hits = 0;
static void IRAM_ATTR isr(void* arg) { hits++; }
void setup() { Serial.begin(115200); gpio_set_direction(4, GPIO_MODE_INPUT); gpio_set_pull_mode(4, GPIO_PULLUP_ONLY); gpio_set_intr_type(4, GPIO_INTR_HIGH_LEVEL); gpio_install_isr_service(0); gpio_isr_handler_add(4, isr, NULL); }
void loop() { Serial.println(hits); delay(20); }`;
    expect(Number(run(code, []))).toBeGreaterThanOrEqual(2);
  });
});
