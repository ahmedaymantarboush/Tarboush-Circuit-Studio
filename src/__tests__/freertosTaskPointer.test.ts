// xTaskCreate / xTaskCreatePinnedToCore start the function that was PASSED, not a function picked by name.
// The old code looked for a function whose name contained "task" or "blink" (or equalled the task's text name).
import { describe, expect, it } from 'vitest';
import { SimulationEngine } from '../simulation/simulationEngine';
import type { TcsProject } from '../types/circuit';

function run(code: string, ms = 400, events?: any[], names?: string[]): string {
  const proj: TcsProject = {
    format: 'tarboush-project', version: 1, exportedAt: new Date().toISOString(), name: 'rtos',
    boards: [{ id: 'esp32-devkit-v1', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'espidf', serialBaudRate: 115200, libraries: [] } as never],
    fileGroups: { g: [{ name: 'main.c', content: code }] } as never, components: [], wires: [], activeBoardId: 'esp32-devkit-v1',
  } as never;
  const eng = new SimulationEngine(proj);
  for (let i = 0; i < 10; i++) eng.step(ms / 10); // a task made in one step starts in the next
  if (names) for (const sn of eng.getCpuSnapshots() as any[]) if (sn.currentTask) names.push(sn.currentTask);
  if (events) events.push(...eng.getProtocolEvents());
  return eng.getSerialLogs()['esp32-devkit-v1'] ?? '';
}
const HEAD = `#include "freertos/FreeRTOS.h"\n#include "freertos/task.h"\n#include "esp_log.h"\n`;

describe('FreeRTOS task creation uses the function pointer', () => {
  it('runs the function passed, not an earlier one whose name contains "task"', () => {
    const log = run(HEAD + `
void helper_task(void *p) { while (1) { printf("HELPER\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void sensor_loop(void *p) { while (1) { printf("SENSOR\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { xTaskCreate(sensor_loop, "s", 2048, NULL, 1, NULL); }`);
    expect(log).toContain('SENSOR'); expect(log).not.toContain('HELPER');
  });
  it('the task text name does not pick the function: the pointer wins', () => {
    const log = run(HEAD + `
void fn_a(void *p) { while (1) { printf("AAA\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void fn_b(void *p) { while (1) { printf("BBB\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { xTaskCreatePinnedToCore(fn_a, "fn_b", 2048, NULL, 1, NULL, 1); }`);
    expect(log).toContain('AAA'); expect(log).not.toContain('BBB');
  });
  it('two tasks from two functions both run; the same function twice makes two tasks with their own parameter', () => {
    const log = run(HEAD + `
void one(void *p) { while (1) { printf("ONE\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void show(void *p) { int n = (int)p; while (1) { printf("N=%d\\n", n); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) {
  xTaskCreate(one, "x", 2048, NULL, 1, NULL);
  xTaskCreate(show, "y", 2048, (void *)7, 1, NULL);
  xTaskCreate(show, "z", 2048, (void *)9, 1, NULL);
}`);
    expect(log).toContain('ONE'); expect(log).toContain('N=7'); expect(log).toContain('N=9');
  });
  it('a function that cannot be found gives a loud notice and starts nothing else', () => {
    const ev: any[] = [];
    const log = run(HEAD + `
void blink_task(void *p) { while (1) { printf("WRONG\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { xTaskCreate(no_such_function, "blink_task", 2048, NULL, 1, NULL); }`, 400, ev);
    expect(log).not.toContain('WRONG');
    expect(ev.some((e) => e.bus === 'Sim' && /xTaskCreate\(\): the task function no_such_function is not defined/.test(e.summary))).toBe(true);
  });
  it('a function-pointer variable (not a plain name) gives a loud notice and starts nothing', () => {
    const ev: any[] = [];
    const log = run(HEAD + `
void blink_task(void *p) { while (1) { printf("WRONG\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { TaskFunction_t f = blink_task; xTaskCreate(f, "t", 2048, NULL, 1, NULL); }`, 400, ev);
    expect(log).not.toContain('WRONG');
    expect(ev.some((e) => e.bus === 'Sim' && /xTaskCreate\(\): the simulator did not model this fully/.test(e.summary))).toBe(true);
  });
  it('the task function is not started again when app_main creates it once', () => {
    const log = run(HEAD + `
void w(void *p) { printf("START\\n"); while (1) { vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { xTaskCreate(w, "w", 2048, NULL, 1, NULL); }`, 600);
    expect((log.match(/START/g) ?? []).length).toBe(1);
  });
  it('&fn works like fn, the call returns pdPASS (1), and the task carries its text name', () => {
    const names: string[] = [];
    const log = run(HEAD + `
void w(void *p) { while (1) { printf("RUN\\n"); vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { int r = xTaskCreate(&w, "my_worker", 2048, NULL, 1, NULL); if (r == 1) printf("CREATED\\n"); }`, 400, undefined, names);
    expect(log).toContain('RUN'); expect(log).toContain('CREATED'); expect(names).toContain('my_worker');
  });
});

// ---- Bounds: a task that makes more tasks must not make one step unbounded or the task list grow without limit. All runs are finite. ----
function engineFor(code: string, mode = 'espidf'): { eng: SimulationEngine; runner: any; ev: any[] } {
  const proj: TcsProject = {
    format: 'tarboush-project', version: 1, exportedAt: new Date().toISOString(), name: 'rtos',
    boards: [{ id: 'esp32-devkit-v1', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: mode, serialBaudRate: 115200, libraries: [] } as never],
    fileGroups: { g: [{ name: 'main.c', content: code }] } as never, components: [], wires: [], activeBoardId: 'esp32-devkit-v1',
  } as never;
  const eng = new SimulationEngine(proj);
  eng.step(1); // creates the runner
  return { eng, runner: (eng as any).runners.get('esp32-devkit-v1'), ev: [] };
}
const live = (r: any): number => r.tasks.filter((t: any) => !t.finished).length;

describe('FreeRTOS task creation is bounded', () => {
  it('a hard cap on live tasks: the extra creations fail with pdFAIL (0) and one Sim notice', () => {
    const { eng, runner } = engineFor(HEAD + `
void w(void *p) { while (1) { vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { int fails = 0; for (int i = 0; i < 40; i++) { if (xTaskCreate(w, "w", 2048, NULL, 1, NULL) != 1) fails++; } printf("FAILS=%d\\n", fails); while (1) { vTaskDelay(pdMS_TO_TICKS(100)); } }`);
    expect(eng.getSerialLogs()['esp32-devkit-v1']).toContain('FAILS=9'); // 32 live tasks in all, app_main being one of them
    expect(live(runner)).toBe(32);
    const n = eng.getProtocolEvents().filter((e: any) => /xTaskCreate/.test(e.summary) && /too many tasks/.test(e.summary));
    expect(n).toHaveLength(1);
  });
  it('a task that makes two copies of itself and returns: the task list stays under the cap and finished records are reclaimed', () => {
    const { eng, runner } = engineFor(HEAD + `
void sp(void *p) { xTaskCreate(sp, "s", 2048, NULL, 1, NULL); xTaskCreate(sp, "s", 2048, NULL, 1, NULL); }
void app_main(void) { xTaskCreate(sp, "s", 2048, NULL, 1, NULL); }`);
    let max = 0;
    for (let i = 0; i < 60; i++) { eng.step(1); max = Math.max(max, live(runner), runner.tasks.length); }
    expect(max).toBeLessThanOrEqual(32);
    expect(eng.getProtocolEvents().some((e: any) => /too many tasks/.test(e.summary))).toBe(true);
  });
  it('a 200-link chain (each task makes the next and returns) advances one link per step, not all in one step', () => {
    const { eng, runner } = engineFor(HEAD + `
void chain(void *p) { int n = (int)p; printf("C%d\\n", n); if (n < 200) xTaskCreate(chain, "c", 2048, (void *)(n + 1), 1, NULL); }
void app_main(void) { xTaskCreate(chain, "c", 2048, (void *)0, 1, NULL); }`);
    for (let i = 0; i < 4; i++) runner.step(1);
    const runs = (eng.getSerialLogs()['esp32-devkit-v1'].match(/C\d+/g) ?? []).length;
    expect(runs).toBeGreaterThanOrEqual(1); expect(runs).toBeLessThanOrEqual(4);
  });
  it('the total work of one step is shared by all tasks: 20 busy tasks cannot cost 20 full budgets', () => {
    const { runner } = engineFor(HEAD + `
volatile int counter = 0;
void busy(void *p) { while (1) { counter++; } }
void app_main(void) { for (int i = 0; i < 20; i++) xTaskCreate(busy, "b", 2048, NULL, 1, NULL); }`);
    runner.step(1); // the busy tasks exist now
    const before = runner.getDebugSnapshot().cycles;
    runner.step(1);
    const used = runner.getDebugSnapshot().cycles - before;
    expect(used).toBeGreaterThan(0);
    expect(used).toBeLessThanOrEqual(12 * 36000);
  });
  it('a busy task does not starve the tasks after it for ever (the next step resumes where the budget ran out)', () => {
    const { eng, runner } = engineFor(HEAD + `
volatile int counter = 0;
void busy(void *p) { while (1) { counter++; } }
void last(void *p) { printf("LAST\\n"); while (1) { vTaskDelay(pdMS_TO_TICKS(100)); } }
void app_main(void) { for (int i = 0; i < 12; i++) xTaskCreate(busy, "b", 2048, NULL, 1, NULL); xTaskCreate(last, "l", 2048, NULL, 1, NULL); }`);
    for (let i = 0; i < 6; i++) runner.step(1);
    expect(eng.getSerialLogs()['esp32-devkit-v1']).toContain('LAST');
  });
});

// ---- Internal scheduler roles are not read from the task's display name: a worker may be called anything. ----
const ARD = (extra: string) => `#include "freertos/FreeRTOS.h"\n#include "freertos/task.h"\n${extra}`;
const internalLoops = (r: any): number => r.tasks.filter((t: any) => !t.spawned && t.name === 'arduino_loop').length;
const count = (log: string, word: string): number => (log.match(new RegExp(word, 'g')) ?? []).length;

describe('xTaskCreate with the scheduler\'s own task names', () => {
  it('a one-shot worker called "arduino_setup" finishes like any worker: exactly one real loop task, loop() keeps running', () => {
    const { eng, runner } = engineFor(ARD(`
void w(void *p) { printf("WORKER\\n"); }
void setup() { Serial.begin(115200); xTaskCreate(w, "arduino_setup", 2048, NULL, 1, NULL); printf("SETUP\\n"); }
void loop() { printf("LOOP\\n"); delay(50); }`), 'arduino');
    for (let i = 0; i < 20; i++) eng.step(20);
    const log = eng.getSerialLogs()['esp32-devkit-v1'];
    expect(count(log, 'WORKER')).toBe(1); expect(count(log, 'SETUP')).toBe(1);
    expect(count(log, 'LOOP')).toBeGreaterThan(2);
    expect(internalLoops(runner)).toBe(1);
  });
  it('a one-shot worker called "arduino_loop" is not restarted with the program\'s loop body', () => {
    const { eng, runner } = engineFor(ARD(`
void w(void *p) { printf("WORKER\\n"); }
void setup() { Serial.begin(115200); xTaskCreate(w, "arduino_loop", 2048, NULL, 1, NULL); }
void loop() { printf("LOOP\\n"); delay(50); }`), 'arduino');
    for (let i = 0; i < 20; i++) eng.step(20);
    const log = eng.getSerialLogs()['esp32-devkit-v1'];
    expect(count(log, 'WORKER')).toBe(1); expect(count(log, 'LOOP')).toBeGreaterThan(2);
    expect(internalLoops(runner)).toBe(1);
    expect(runner.tasks.filter((t: any) => t.spawned && !t.finished)).toHaveLength(0);
  });
  it('the real setup() still hands over to exactly one loop(), with and without workers', () => {
    const { eng, runner } = engineFor(ARD(`
void setup() { Serial.begin(115200); printf("SETUP\\n"); }
void loop() { printf("LOOP\\n"); delay(50); }`), 'arduino');
    for (let i = 0; i < 10; i++) eng.step(20);
    expect(count(eng.getSerialLogs()['esp32-devkit-v1'], 'SETUP')).toBe(1); expect(internalLoops(runner)).toBe(1);
  });
  it('ONE step: loop() output appears right after setup() output in that same step', () => {
    const proj: TcsProject = {
      format: 'tarboush-project', version: 1, exportedAt: new Date().toISOString(), name: 'rtos',
      boards: [{ id: 'esp32-devkit-v1', boardKind: 'esp32-devkit-v1', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'arduino', serialBaudRate: 115200, libraries: [] } as never],
      fileGroups: { g: [{ name: 'main.c', content: ARD(`
void setup() { Serial.begin(115200); printf("SETUP\\n"); }
void loop() { printf("LOOP\\n"); delay(50); }`) }] } as never, components: [], wires: [], activeBoardId: 'esp32-devkit-v1',
    } as never;
    const eng = new SimulationEngine(proj);
    eng.step(20); // the very first step: setup() runs and loop() follows in it
    const log = eng.getSerialLogs()['esp32-devkit-v1'] ?? '';
    expect(log.indexOf('SETUP')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('LOOP')).toBeGreaterThan(log.indexOf('SETUP'));
  });
  it('a sketch with loop() and no setup() keeps looping', () => {
    const { eng, runner } = engineFor(ARD(`
void loop() { printf("LOOP\\n"); delay(50); }`), 'arduino');
    for (let i = 0; i < 20; i++) eng.step(20);
    expect(count(eng.getSerialLogs()['esp32-devkit-v1'], 'LOOP')).toBeGreaterThan(2); expect(internalLoops(runner)).toBe(1);
  });
  it('the live-task cap counts every scheduler record, internal ones too', () => {
    const { eng, runner } = engineFor(ARD(`
void w(void *p) { while (1) { vTaskDelay(pdMS_TO_TICKS(100)); } }
void setup() { Serial.begin(115200); int f = 0; for (int i = 0; i < 40; i++) { if (xTaskCreate(w, "arduino_loop", 2048, NULL, 1, NULL) != 1) f++; } printf("FAILS=%d\\n", f); }
void loop() { delay(50); }`), 'arduino');
    for (let i = 0; i < 6; i++) eng.step(20);
    expect(eng.getSerialLogs()['esp32-devkit-v1']).toContain('FAILS=9');
    expect(live(runner)).toBeLessThanOrEqual(32);
    expect(internalLoops(runner)).toBe(1);
  });
});
