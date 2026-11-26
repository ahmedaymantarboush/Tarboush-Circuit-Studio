// Sweep of the HAL GPIO calls over every port pin of the STM32F4DISCOVERY (pin table: UM1472 Table 7, see f407DiscoveryPins.test.ts).
// All GPIO pins carry a 1 kOhm load to ground; after the call exactly the intended pin may be high.
import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { SimulationEngine } from '../simulation/simulationEngine';

const board = MCU_CATALOG.find((x) => x.kind === 'stm32f407-discovery')!;
const gpio = board.pins.filter((p) => p.stmPort !== undefined && p.stmPin !== undefined);
const wire = (id: string, a: [string, string], b: [string, string]) => ({ id, from: { nodeId: a[0], pinId: a[1] }, to: { nodeId: b[0], pinId: b[1] } });
const components = [...gpio.map((p, i) => ({ id: `r${i}`, kind: 'resistor', x: 300, y: 40 * i, props: { resistance: 1000 } })), { id: 'g', kind: 'power-gnd', x: 0, y: 340 }];
const wires = gpio.flatMap((p, i) => [wire(`a${i}`, ['b', p.id], [`r${i}`, 'A']), wire(`c${i}`, [`r${i}`, 'B'], ['g', 'GND'])]);

// the level the engine records as last written per net (what a 74HC595 clocked by a HAL pin sees): the GPIO mirror of the HAL call
let lastWritten = 0;
function highPins(body: string): string[] {
  const code = `int main(void) { HAL_Init(); ${body} while (1) { } }`;
  const e = new SimulationEngine({ format: 'tarboush-project', version: 1, exportedAt: '', name: 't', activeBoardId: 'b',
    boards: [{ id: 'b', boardKind: 'stm32f407-discovery', x: 0, y: 0, activeFileGroupId: 'g', languageMode: 'stm32hal', serialBaudRate: 115200, libraries: [] }],
    fileGroups: { g: [{ name: 'main.c', content: code }] }, components, wires } as any);
  for (let i = 0; i < 3; i++) e.step(20);
  lastWritten = [...((e as any).driveLevels as Map<string, { board: string; high: boolean }>).values()].filter((x) => x.high).length;
  const v = e.getTelemetry().nodeVoltages as Record<string, number>;
  return gpio.filter((p) => (v[`b:${p.id}`] ?? 0) > 2.5).map((p) => p.id);
}
const call = (fn: string, p: { stmPort?: string; stmPin?: number }, extra = '') => `${fn}(GPIO${p.stmPort}, (1 << ${p.stmPin})${extra});`;

describe('HAL GPIO sweep over every Discovery port pin', () => {
  it('the board has the ports A to E and H, and a lot of pins to sweep', () => {
    expect([...new Set(gpio.map((p) => p.stmPort))].sort()).toEqual(['A', 'B', 'C', 'D', 'E', 'H']);
    expect(gpio.length).toBeGreaterThanOrEqual(80);
  });
  it.each(gpio.map((p) => [p.id, p] as const))('%s: WritePin SET drives only that pin; SET then RESET leaves nothing high; Toggle twice returns low', (id, p) => {
    expect(highPins(call('HAL_GPIO_WritePin', p, ', GPIO_PIN_SET'))).toEqual([id]); expect(lastWritten).toBe(1);
    expect(highPins(call('HAL_GPIO_WritePin', p, ', GPIO_PIN_SET') + call('HAL_GPIO_WritePin', p, ', GPIO_PIN_RESET'))).toEqual([]); expect(lastWritten).toBe(0);
    expect(highPins(call('HAL_GPIO_TogglePin', p))).toEqual([id]); expect(lastWritten).toBe(1);
    expect(highPins(call('HAL_GPIO_TogglePin', p) + call('HAL_GPIO_TogglePin', p))).toEqual([]); expect(lastWritten).toBe(0);
  });
});
