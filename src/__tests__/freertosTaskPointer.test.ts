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
  eng.step(ms);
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
    expect(ev.some((e) => e.bus === 'Sim' && /xTaskCreate\(\) could not run/.test(e.summary))).toBe(true);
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
