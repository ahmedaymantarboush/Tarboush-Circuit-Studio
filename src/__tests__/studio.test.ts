import { describe, expect, it } from 'vitest';
import React from 'react';
import ReactDOM from 'react-dom/client';
import { act } from 'react';
import App from '../App';

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
import {
  MCU_CATALOG,
  getBoardDefinition,
  isEspBoard,
} from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG, getComponentDefinition } from '../catalog/componentCatalog';
import {
  assembleAvrBlinkHex,
  getBuiltInSampleHexFiles,
  parseIntelHex,
  parseRawBinary,
} from '../simulation/firmwareParsers';
import { SimulationEngine } from '../simulation/simulationEngine';
import { createSpiceMemory, solveCircuitElectricalNetwork } from '../simulation/spiceSolver';
import {
  exportBomCsv,
  exportKicadNetlist,
  exportSchematicSvg,
  exportSpiceNetlist,
  normalizeTcsProject,
  smartAutoWireComponent,
} from '../services/exportService';
import { inferComponentDraftFromDatasheet, searchDatasheetOnline } from '../services/datasheetService';
import { DEMO_PROJECTS, getWorkspaceUserProject } from '../services/demoProjects';
import type { TcsProject } from '../types/circuit';

describe('Tarboush Circuit Studio — Core Verification', () => {
  it('loads user Projects/my-test-project with ESP32-S3 ESP-IDF and blinks GPIO2 LED', () => {
    const { project } = getWorkspaceUserProject();
    expect(project.name).toBe('my-test-project');
    expect(project.boards[0].boardKind).toBe('esp32-s3');
    expect(project.boards[0].languageMode).toBe('espidf');
    expect(project.boards[0].serialBaudRate).toBe(115200);
    expect(project.components.length).toBeGreaterThanOrEqual(2);

    const engine = new SimulationEngine(project);
    // Step 100ms -> GPIO2 should be HIGH (1) and LED lit
    engine.step(100);
    let tel = engine.getTelemetry();
    const vHigh = tel.nodeVoltages['esp32-s3:GPIO2'];
    expect(vHigh).toBeGreaterThan(2.8);
    expect(tel.componentStates['led-gpio2']?.lit).toBe(true);
    expect(tel.componentStates['led-gpio2']?.currentMa).toBeGreaterThan(1);

    // Advance past 1000ms vTaskDelay -> GPIO2 switches LOW (0) and LED turns off
    for (let i = 0; i < 20; i++) engine.step(55);
    tel = engine.getTelemetry();
    const vLow = tel.nodeVoltages['esp32-s3:GPIO2'];
    expect(vLow).toBeLessThan(0.5);
    expect(tel.componentStates['led-gpio2']?.lit).toBe(false);
  });

  it('supports ESP-IDF on every single ESP MCU in the catalog', () => {
    const espBoards = MCU_CATALOG.filter((b) => isEspBoard(b));
    expect(espBoards.length).toBeGreaterThanOrEqual(11);

    for (const def of espBoards) {
      expect(def.supportedLanguages).toContain('espidf');
      const ledPin = def.pins.find((p) => p.gpioNumber !== undefined && p.type !== 'vcc' && p.type !== 'gnd');
      const gpio = ledPin?.gpioNumber ?? 2;

      const proj: TcsProject = {
        format: 'tarboush-project',
        version: 1,
        exportedAt: new Date().toISOString(),
        name: `test-${def.kind}`,
        boards: [
          {
            id: def.kind,
            boardKind: def.kind,
            x: 50,
            y: 50,
            activeFileGroupId: 'grp',
            languageMode: 'espidf',
            serialBaudRate: 115200,
            libraries: [],
          },
        ],
        fileGroups: {
          grp: [
            {
              name: 'main.c',
              content: `
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "driver/gpio.h"
#include "esp_log.h"
void app_main(void) {
  gpio_set_direction(${gpio}, GPIO_MODE_OUTPUT);
  ESP_LOGI("TEST", "ESP-IDF Running on ${def.shortName}");
  while (1) {
    gpio_set_level(${gpio}, 1);
    vTaskDelay(pdMS_TO_TICKS(500));
    gpio_set_level(${gpio}, 0);
    vTaskDelay(pdMS_TO_TICKS(500));
  }
}`,
            },
          ],
        },
        components: [],
        wires: [],
        activeBoardId: def.kind,
      };

      const eng = new SimulationEngine(proj);
      eng.step(50);
      const pinId = ledPin?.id ?? `GPIO${gpio}`;
      expect(eng.getTelemetry().nodeVoltages[`${def.kind}:${pinId}`]).toBeGreaterThan(2.5);
      expect(eng.getSerialLogs()[def.kind]).toContain('ESP-IDF Running');
    }
  });

  it('executes real AVR8 .HEX machine code via avr8js on Arduino Uno (D13 toggles)', () => {
    const hex = assembleAvrBlinkHex(0x05, 0x20, 1); // fast toggle PORTB.5 (D13)
    const parsed = parseIntelHex(hex, 'uno_blink.hex');
    expect(parsed.valid).toBe(true);

    const proj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: new Date().toISOString(),
      name: 'avr-hex-test',
      boards: [
        {
          id: 'uno',
          boardKind: 'arduino-uno',
          x: 50,
          y: 50,
          activeFileGroupId: 'g',
          languageMode: 'hex',
          serialBaudRate: 9600,
          libraries: [],
          firmwareBinary: parsed.info,
        },
      ],
      fileGroups: { g: [] },
      components: [],
      wires: [],
      activeBoardId: 'uno',
    };

    const eng = new SimulationEngine(proj);
    let sawHigh = false;
    let sawLow = false;
    for (let i = 0; i < 40; i++) {
      eng.step(10);
      const v = eng.getTelemetry().nodeVoltages['uno:D13'] ?? 0;
      if (v > 4.0) sawHigh = true;
      if (v < 0.5) sawLow = true;
    }
    expect(sawHigh).toBe(true);
    expect(sawLow).toBe(true);
  });

  it('supports ARM boards (STM32 BluePill HAL & RP2040 Pico MicroPython + HEX)', () => {
    // 1. STM32 HAL test
    const stmProj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: new Date().toISOString(),
      name: 'stm32-hal-test',
      boards: [
        {
          id: 'stm',
          boardKind: 'stm32f103-bluepill',
          x: 50,
          y: 50,
          activeFileGroupId: 'g',
          languageMode: 'stm32hal',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        g: [
          {
            name: 'main.c',
            content: `
int main(void) {
  HAL_Init();
  while (1) {
    HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_SET);
    HAL_Delay(200);
    HAL_GPIO_WritePin(GPIOC, GPIO_PIN_13, GPIO_PIN_RESET);
    HAL_Delay(200);
  }
}`,
          },
        ],
      },
      components: [],
      wires: [],
      activeBoardId: 'stm',
    };
    const stmEng = new SimulationEngine(stmProj);
    stmEng.step(40);
    expect(stmEng.getTelemetry().nodeVoltages['stm:PC13']).toBeGreaterThan(2.5);
    stmEng.step(200);
    expect(stmEng.getTelemetry().nodeVoltages['stm:PC13']).toBeLessThan(0.5);

    // 2. RP2040 Pico MicroPython test
    const picoProj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: new Date().toISOString(),
      name: 'pico-mp-test',
      boards: [
        {
          id: 'pico',
          boardKind: 'rp2040-pico',
          x: 50,
          y: 50,
          activeFileGroupId: 'g',
          languageMode: 'micropython',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: {
        g: [
          {
            name: 'main.py',
            content: `
from machine import Pin
import time
led = Pin(15, Pin.OUT)
while True:
    led.value(1)
    time.sleep_ms(300)
    led.value(0)
    time.sleep_ms(300)
`,
          },
        ],
      },
      components: [],
      wires: [],
      activeBoardId: 'pico',
    };
    const picoEng = new SimulationEngine(picoProj);
    picoEng.step(40);
    expect(picoEng.getTelemetry().nodeVoltages['pico:GP15']).toBeGreaterThan(2.5);

    // 3. Built-in STM32 & RP2040 HEX sample validation. A .bin sample (the ESP32 app and merged images) is not Intel HEX: it
    // carries its bytes in binBytes and the board's own image check covers it (hexSampleFit.test.tsx), so only the .hex ones
    // are parsed here.
    const samples = getBuiltInSampleHexFiles();
    const hexSamples = samples.filter((s) => s.binBytes === undefined);
    expect(hexSamples.length).toBeGreaterThanOrEqual(6);
    for (const s of hexSamples) {
      const p = parseIntelHex(s.hexText, s.fileName);
      expect(p.valid).toBe(true);
    }
    for (const s of samples.filter((s) => s.binBytes !== undefined)) {
      expect(s.hexText).toBe('');
      expect(parseIntelHex(s.hexText, s.fileName).valid).toBe(false);
    }
  });

  it('validates Intel HEX checksums, rejects bad records, and detects ESP-IDF 0xE9 binaries', () => {
    const bad = parseIntelHex(':02000000123400\n:00000001FF\n');
    expect(bad.valid).toBe(false);
    expect(bad.errors.some((e) => e.includes('Checksum'))).toBe(true);

    const espBin = new Uint8Array(32);
    espBin[0] = 0xe9;
    espBin[4] = 0x00;
    espBin[5] = 0x10;
    espBin[12] = 0x09; // ESP32-S3 chip ID
    const parsedBin = parseRawBinary(espBin, 'app.bin');
    expect(parsedBin.valid).toBe(true);
    expect(parsedBin.info.archHint).toContain('ESP32-S3');
  });

  it('solves MNA SPICE divider voltage and detects short circuits & 5V->3.3V logic warnings', () => {
    const proj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '',
      name: 'divider',
      boards: [],
      fileGroups: {},
      components: [
        { id: 'v5', kind: 'power-5v', x: 0, y: 0, props: { voltage: 5.0 } },
        { id: 'gnd', kind: 'power-gnd', x: 0, y: 100 },
        { id: 'r1', kind: 'resistor', x: 100, y: 0, props: { resistance: 10000 } },
        { id: 'r2', kind: 'resistor', x: 100, y: 100, props: { resistance: 10000 } },
      ],
      wires: [
        { id: 'w1', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'r1', pinId: 'A' } },
        { id: 'w2', from: { nodeId: 'r1', pinId: 'B' }, to: { nodeId: 'r2', pinId: 'A' } },
        { id: 'w3', from: { nodeId: 'r2', pinId: 'B' }, to: { nodeId: 'gnd', pinId: 'GND' } },
      ],
      activeBoardId: '',
    };

    const tel = solveCircuitElectricalNetwork(proj, {}, createSpiceMemory());
    expect(tel.nodeVoltages['r1:B']).toBeCloseTo(2.5, 1);
    expect(tel.faults.length).toBe(0);

    // Now test 5V-to-3.3V warning + VCC-GND short circuit detection
    const faultProj: TcsProject = {
      format: 'tarboush-project',
      version: 1,
      exportedAt: '',
      name: 'faulty',
      boards: [
        {
          id: 'esp',
          boardKind: 'esp32-s3',
          x: 0,
          y: 0,
          activeFileGroupId: 'g',
          languageMode: 'espidf',
          serialBaudRate: 115200,
          libraries: [],
        },
      ],
      fileGroups: { g: [] },
      components: [{ id: 'v5', kind: 'power-5v', x: 200, y: 0, props: { voltage: 5.0 } }],
      wires: [
        { id: 'w1', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'esp', pinId: 'GPIO4' } },
        { id: 'w2', from: { nodeId: 'v5', pinId: 'OUT' }, to: { nodeId: 'esp', pinId: 'GND' } },
      ],
      activeBoardId: 'esp',
    };
    const faultTel = solveCircuitElectricalNetwork(faultProj, {}, createSpiceMemory());
    expect(faultTel.faults.some((f) => f.severity === 'critical')).toBe(true);
  });

  it('has 115+ parts, 50+ boards, 15+ examples, fixes .tcs baud rates, exports BOM/SPICE/KiCad, auto-wires, and builds custom datasheet parts', async () => {
    expect(COMPONENT_CATALOG.length).toBeGreaterThanOrEqual(115);
    expect(MCU_CATALOG.length).toBeGreaterThanOrEqual(50);
    expect(DEMO_PROJECTS.length).toBeGreaterThanOrEqual(15);
    expect(getComponentDefinition('pn532-nfc').i2cAddress).toBe(0x24);
    expect(getBoardDefinition('esp32-s3').supportedLanguages).toContain('espidf');
    expect(getBoardDefinition('m5stack-cardputer').supportedLanguages).toContain('espidf');

    const { project, diagnostics } = normalizeTcsProject({
      name: 'broken-baud',
      boards: [{ id: 'b1', boardKind: 'esp32-s3', serialBaudRate: 0 }],
    });
    expect(project.boards[0].serialBaudRate).toBe(115200);
    expect(diagnostics.length).toBe(1);

    const { project: userProj } = getWorkspaceUserProject();
    expect(exportBomCsv(userProj)).toContain('ESP32-S3');
    expect(exportSpiceNetlist(userProj)).toContain('.tran');
    expect(exportKicadNetlist(userProj)).toContain('(export');

    const draft = inferComponentDraftFromDatasheet(
      'BME680',
      'Bosch I2C 3.3V gas temperature humidity sensor',
      'https://example.com/bme680.pdf'
    );
    expect(draft.isCustom).toBe(true);
    expect(draft.behavior).toBe('i2c-device');

    const wires = smartAutoWireComponent(
      { ...userProj, components: [{ id: 'nfc', kind: 'pn532-nfc', x: 300, y: 200 }], wires: [] },
      { id: 'nfc', kind: 'pn532-nfc', x: 300, y: 200 },
      userProj.boards[0]
    );
    expect(wires.length).toBeGreaterThanOrEqual(4);

    // Offline-safe check of searchDatasheetOnline
    const ds = await searchDatasheetOnline('ATmega328P');
    expect(ds.hits.length).toBeGreaterThan(0);

    const svg = exportSchematicSvg(userProj);
    expect(svg).toContain('<svg');
    expect(svg).toContain('Tarboush Circuit Studio');
  });

  it('renders Studio Editor by default with all toolbar buttons, tabs, and navigates all 12 platform pages', async () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = ReactDOM.createRoot(container);

    window.location.hash = '';
    await act(async () => {
      root.render(React.createElement(App));
    });
    expect(container.textContent).toContain('Compile & Run');
    expect(container.textContent).toContain('my-test-project');
    expect(container.textContent).toContain('Compiler Output');
    expect(container.textContent).toContain('AI Agent');
    expect(container.textContent).toContain('Virtual FS');
    // Only the main pages sit in the bar (or none on small screens); the rest are under "All pages" / the menu.
    const allPages = [...container.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'All pages' || b.getAttribute('aria-label') === 'Open Navigation Menu') as HTMLButtonElement;
    expect(allPages).toBeTruthy();
    await act(async () => { allPages.click(); });
    expect(container.textContent).toContain('Plans & Pro');
    expect(container.textContent).toContain('For Schools');
    expect(container.textContent).toContain('My Projects');
    await act(async () => { allPages.click(); });

    const routeChecks: Array<[string, string]> = [
      ['#/home', 'Simulated Live in Your Browser'],
      ['#/examples', 'Circuit & Firmware Examples Gallery'],
      ['#/simulators', 'Microcontrollers & Dev Kits'],
      ['#/docs', 'Tarboush Circuit Studio Documentation'],
      ['#/pricing', 'Plans & Included Pro Capabilities'],
      ['#/classroom', 'Tarboush Classroom & Virtual Lab Manager'],
      ['#/projects', 'My Projects, Saved Circuits & Custom Chips'],
      ['#/blog', 'Tarboush Circuit Studio'],
      ['#/about', 'About Tarboush Circuit Studio'],
      ['#/apps', 'Tarboush Circuit Studio Apps & Offline Bundles'],
      ['#/tools/image-to-code', 'tarboush_bitmap'],
      ['#/analog', 'NE555'],
      ['#/editor', 'Compile & Run'],
    ];

    for (const [hash, expectedText] of routeChecks) {
      window.location.hash = hash;
      await act(async () => {
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
      expect(container.textContent).toContain(expectedText);
    }

    // Verify Responsive layouts across 320px phone, 375px phone, 820px portrait tablet, 1024px landscape tablet, and 1280px desktop
    const prevWidth = window.innerWidth;
    for (const phoneW of [320, 375]) {
      Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: phoneW });
      await act(async () => {
        window.dispatchEvent(new Event('resize'));
      });
      const mobileNav = container.querySelector('.mobile-bottom-tabs');
      expect(mobileNav).not.toBeNull();
      expect(container.querySelector('[aria-label="Open Navigation Menu"]')).not.toBeNull();
    }

    // Tap "Tools" mobile tab
    const toolsBtn = Array.from(container.querySelector('.mobile-bottom-tabs')?.querySelectorAll('button') ?? []).find((b) =>
      b.textContent?.includes('Tools')
    );
    await act(async () => {
      toolsBtn?.click();
    });
    expect(container.textContent).toContain('Studio Tools & Quick Exports');

    // Verify 820px portrait tablet stacks studio-main vertically and exposes drawer menu button
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 820 });
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    const studioMain820 = container.querySelector('.studio-main') as HTMLElement | null;
    expect(studioMain820?.style.flexDirection).toBe('column');
    expect(container.querySelector('[aria-label="Open Navigation Menu"]')).not.toBeNull();

    // Verify 1024px landscape tablet uses horizontal split
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1024 });
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    const studioMain1024 = container.querySelector('.studio-main') as HTMLElement | null;
    expect(studioMain1024?.style.flexDirection).toBe('row');

    // Verify Device Preview Switcher toggle on Desktop (1280px)
    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1280 });
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });
    const mobilePreviewBtn = container.querySelector('[title="Preview Mobile Screen"]') as HTMLButtonElement | null;
    await act(async () => {
      mobilePreviewBtn?.click();
    });
    expect(container.querySelector('.preview-frame-mobile')).not.toBeNull();
    expect(container.querySelector('.mobile-bottom-tabs')).not.toBeNull();

    Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: prevWidth });
    await act(async () => {
      window.dispatchEvent(new Event('resize'));
    });

    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('serves built-in offline datasheets cleanly even with zero internet connection', async () => {
    const origFetch = globalThis.fetch;
    (globalThis as any).fetch = () => Promise.reject(new Error('Offline'));
    try {
      const espRes = await searchDatasheetOnline('ESP32-S3');
      expect(espRes.specs.Architecture).toContain('Xtensa');
      expect(espRes.hits.some((h) => h.source === 'Built-in Offline Spec')).toBe(true);

      const bmeRes = await searchDatasheetOnline('BME280');
      expect(bmeRes.specs.Interface).toContain('I2C');
      expect(bmeRes.hits.length).toBeGreaterThan(1);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
