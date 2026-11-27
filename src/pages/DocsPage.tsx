import React, { useMemo, useState } from 'react';
import { pageTitle } from '../services/pageTitles';
import { BookOpen, Cpu, FileCode2, Globe, Search, ShieldCheck, Sparkles, Terminal, Wrench } from 'lucide-react';

interface Props {
  lang?: string;
  onOpenDatasheet: (query: string) => void;
  onOpenEditor: () => void;
}

export const DocsPage: React.FC<Props> = ({ lang, onOpenDatasheet, onOpenEditor }) => {
  const [search, setSearch] = useState('');
  const [activeId, setActiveId] = useState('getting-started');

  const sections = [
    {
      id: 'getting-started',
      icon: <BookOpen size={15} color="#FF9852" />,
      title: '1. Getting Started & Editor Tour',
      summary: 'Two-row IDE + interactive canvas, multi-board switcher, and bottom oscilloscope dock.',
      details: [
        'Use the top Platform Bar to switch between Studio Editor, Pure Analog, Examples, 54+ Simulators, Image-to-Code, Classroom, Plans, and My Projects.',
        'Click Compile or Compile & Run in Row 2 to check the project (entry points, firmware, netlist; nothing is compiled), then run the live electrical simulation.',
        'Drag any component or MCU board, click pins to route color-coded wires, or use Auto-Wire for 1-click I2C/SPI/UART/GPIO hookups.',
      ],
      code: `// Quick Start Workflow:\n// 1. Pick a board pill or click "+ Board"\n// 2. Write ESP-IDF / Arduino / HAL / MicroPython (or drop a .HEX)\n// 3. Click "Compile & Run" and open 4-Ch Scope or Logic Analyzer`,
    },
    {
      id: 'espidf',
      icon: <Cpu size={15} color="#f59e0b" />,
      title: '2. ESP-IDF on All 17 ESP MCUs',
      summary: 'Native FreeRTOS, GPIO, LEDC PWM, ADC, I2C, and interactive sdkconfig on every Espressif target.',
      details: [
        'Every ESP chip (ESP32, S2, S3, C3, C6, H2, P4, ESP-CAM, M5Stack, Seeed XIAO, ESP8266) supports ESP-IDF.',
        'Open "sdkconfig" to tune CPU frequency (80/160/240 MHz), Flash size, FreeRTOS tick rate, and PSRAM mode.',
        'Includes app_main(), xTaskCreate(), vTaskDelay(), gpio_set_level(), ledc_set_duty(), i2c_master_write_to_device(), and ESP_LOGI.',
      ],
      code: `#include "freertos/FreeRTOS.h"\n#include "driver/gpio.h"\nvoid app_main(void) {\n  gpio_set_direction(2, GPIO_MODE_OUTPUT);\n  while (1) { gpio_set_level(2, 1); vTaskDelay(pdMS_TO_TICKS(500)); }\n}`,
    },
    {
      id: 'hex',
      icon: <FileCode2 size={15} color="#c084fc" />,
      title: '3. Direct .HEX / .UF2 / .BIN / .ELF Flashing',
      summary: 'Run real AVR8 and RP2040 machine code plus ESP-IDF 0xE9 & STM32 Thumb binaries.',
      details: [
        'Drag any compiled .hex, .uf2, .bin, or .elf file straight onto a microcontroller board on the canvas.',
        'The ATmega328P runs machine code via avr8js (tested). Mega2560 and ATtiny use the same core but are experimental and untested.',
        'RP2040 Pico binaries execute via rp2040js; STM32 & ESP binaries expose CPU PC, SP, cycles, and disassembly.',
      ],
      code: `:100000000C9434000C9449000C9449000C94490024\n// Drag & drop any Intel HEX or UF2 file directly onto the MCU PCB!`,
    },
    {
      id: 'components',
      icon: <Wrench size={15} color="#4ade80" />,
      title: '4. Component Studio & Custom Chips',
      summary: 'Create new parts visually or edit pins, electrical behavior, and visuals of existing parts.',
      details: [
        'Click "Part Studio" in the toolbar or "Edit Part" when any component is selected on the canvas.',
        'Add/remove pins, change package style (DIP IC, PCB module, sensor, display), set resistance/forward voltage, and save.',
        'Custom Chip Builder lets you author .chip.json manifests + C behavioral callbacks.',
      ],
      code: `{\n  "name": "Custom_Sensor",\n  "pins": ["VCC", "GND", "SDA", "SCL"],\n  "behavior": "i2c-device",\n  "i2cAddress": 36\n}`,
    },
    {
      id: 'datasheets',
      icon: <Globe size={15} color="#FF9852" />,
      title: '5. Live Internet Datasheet Browser',
      summary: 'Fetch real manuals & specs online and convert any IC into a ready-to-wire part.',
      details: [
        'Open Datasheets from the top toolbar or any selected component inspector.',
        'Queries Internet Archive manuals, Wikipedia specs, and distributor PDF links in real time.',
        'Click "Import as New Component" to auto-generate pinout and properties directly inside Part Studio.',
      ],
      code: `// Built-in examples: "ESP32-S3", "PN532 NFC", "NE555 Timer", "LM358 OpAmp", "BME280"`,
    },
    {
      id: 'spice',
      icon: <ShieldCheck size={15} color="#f87171" />,
      title: '6. Nodal Solver (behavioural) & Smoke Guard',
      summary: 'A simplified nodal-analysis solver estimates analog node voltages, currents, and safety faults. It is a behavioural model, not full SPICE.',
      details: [
        'Solves voltage dividers, RC PWM smoothing filters, LED forward drop, op-amps, NE555 timers, and switches.',
        'Pre-Flight Verify & Faults tab detects VCC-GND short circuits, 5V-to-3.3V logic mismatches, and LED overcurrents.',
        'Switch on V-Overlay in the canvas floating bar to inspect live voltages on every wire.',
      ],
      code: `V(LED_A) = 3.30V | R_series = 220 Ohm | Vf = 2.10V => I_f = (3.30 - 2.10) / 220 = 5.45 mA`,
    },
    {
      id: 'linux',
      icon: <Terminal size={15} color="#22c55e" />,
      title: '7. Raspberry Pi Linux Shell & Virtual FS',
      summary: 'Interactive bash prompt (`pinout`, `i2cdetect`, `idf.py`) + LittleFS / SPIFFS virtual storage.',
      details: [
        'Switch the Left Pane tab to "Linux / CLI" for interactive bash & SDK terminal commands.',
        'Use "Virtual FS" to edit JSON configs, calibration CSVs, or web assets stored alongside firmware.',
      ],
      code: `$ uname -a\n$ pinout\n$ i2cdetect -y 1`,
    },
    {
      id: 'ai',
      icon: <Sparkles size={15} color="#fbbf24" />,
      title: '8. AI Circuit Agent, Tutor & Exports',
      summary: 'Generate circuits from prompts, check wiring in AI Tutor, and export KiCad/SPICE/BOM.',
      details: [
        'AI Studio generates full multi-part circuits + firmware from natural language descriptions.',
        'AI Tutor in the bottom dock answers pinout, Ohm’s law, and debugging questions.',
        'File menu exports CSV BOMs, SVG/PNG schematics, SPICE .cir, KiCad .net, and Markdown reports.',
      ],
      code: `Prompt: "Build an ESP32-S3 MQTT environmental logger with BME280, SSD1306 OLED & status LED"`,
    },
  ];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return sections;
    return sections.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.summary.toLowerCase().includes(q) ||
        s.details.some((d) => d.toLowerCase().includes(q))
    );
  }, [search]);

  const current = filtered.find((s) => s.id === activeId) ?? filtered[0] ?? sections[0];

  return (
    <div className="site-scroll-page">
      <div className="site-container" style={{ padding: '28px 20px 60px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <span className="chip">REFERENCE & GUIDES</span>
            <h1 style={{ margin: '8px 0 4px', fontSize: 28 }}>{pageTitle('docs', lang)}</h1>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn" onClick={() => onOpenDatasheet('ESP32-S3')}>
              <BookOpen size={14} /> Search Internet Datasheets
            </button>
            <button className="btn btn-primary" onClick={onOpenEditor}>
              Open Studio Editor
            </button>
          </div>
        </div>

        <div className="resp-sidebar-layout" style={{ marginTop: 22 }}>
          {/* Sidebar Navigation Tree */}
          <div className="showcase-card" style={{ padding: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ position: 'relative', marginBottom: 4 }}>
              <Search size={13} style={{ position: 'absolute', left: 9, top: 8, color: 'var(--text-muted)' }} />
              <input
                className="input"
                style={{ paddingLeft: 28 }}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search docs..."
              />
            </div>
            {filtered.map((s) => (
              <button
                key={s.id}
                onClick={() => setActiveId(s.id)}
                className={`feature-tab-btn ${current.id === s.id ? 'active' : ''}`}
                style={{ padding: '9px 10px', display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5 }}
              >
                {s.icon}
                <span>{s.title}</span>
              </button>
            ))}
          </div>

          {/* Active Article Content */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="showcase-card" style={{ padding: 20 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 19, fontWeight: 800 }}>
                {current.icon}
                <span>{current.title}</span>
              </div>
              <p style={{ color: 'var(--text-muted)', fontSize: 14, marginTop: 8 }}>{current.summary}</p>
              <ul style={{ margin: '14px 0', paddingLeft: 20, lineHeight: 1.7, fontSize: 13.5 }}>
                {current.details.map((d) => (
                  <li key={d}>{d}</li>
                ))}
              </ul>
              <pre
                className="mono"
                style={{
                  background: 'var(--code-bg)',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  padding: 12,
                  fontSize: 12,
                  color: '#93c5fd',
                  overflowX: 'auto',
                }}
              >
                {current.code}
              </pre>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
