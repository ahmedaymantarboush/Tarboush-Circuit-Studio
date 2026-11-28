import { describe, expect, it } from 'vitest';
import { MCU_CATALOG } from '../catalog/mcuCatalog';
import { COMPONENT_CATALOG } from '../catalog/componentCatalog';

/** Header order as printed on the real boards (top→bottom, USB at the bottom unless stated), from the vendors' pinout diagrams. */
const col = (kind: string, side: 'left' | 'right') =>
  MCU_CATALOG.find((b) => b.kind === kind)!.pins.filter((p) => p.side === side).sort((a, b) => a.offset - b.offset).map((p) => p.id);

describe('MCU header pinouts match the real boards (same pins, same order)', () => {
  it('Raspberry Pi Pico (pins 1-20 left, 40-21 right)', () => {
    expect(col('rp2040-pico', 'left').map((i) => i.replace(/GND\d*/, 'GND'))).toEqual(
      ['GP0', 'GP1', 'GND', 'GP2', 'GP3', 'GP4', 'GP5', 'GND', 'GP6', 'GP7', 'GP8', 'GP9', 'GND', 'GP10', 'GP11', 'GP12', 'GP13', 'GND', 'GP14', 'GP15']);
    expect(col('rp2040-pico', 'right').map((i) => i.replace(/GND\d*/, 'GND'))).toEqual(
      ['VBUS', 'VSYS', 'GND', '3V3_EN', '3V3', 'ADC_VREF', 'GP28', 'AGND', 'GP27', 'GP26', 'RUN', 'GP22', 'GND', 'GP21', 'GP20', 'GP19', 'GP18', 'GND', 'GP17', 'GP16']);
  });

  it('ESP32 DevKit V1 (30-pin DOIT)', () => {
    expect(col('esp32-devkit-v1', 'left')).toEqual(['EN', 'VP', 'VN', 'GPIO34', 'GPIO35', 'GPIO32', 'GPIO33', 'GPIO25', 'GPIO26', 'GPIO27', 'GPIO14', 'GPIO12', 'GPIO13', 'GND', 'VIN']);
    expect(col('esp32-devkit-v1', 'right')).toEqual(['GPIO23', 'GPIO22', 'GPIO1', 'GPIO3', 'GPIO21', 'GPIO19', 'GPIO18', 'GPIO5', 'GPIO17', 'GPIO16', 'GPIO4', 'GPIO2', 'GPIO15', 'GND2', '3V3']);
  });

  it('ESP32-S3-DevKitC-1 (full J1 / J3, v1.1)', () => {
    // J1 and J3 pin order per the Espressif user guide v1.1 (URL in the sources block below).
    expect(col('esp32-s3', 'left')).toEqual(['3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18', 'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND']);
    expect(col('esp32-s3', 'right')).toEqual(['GND2', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37', 'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4']);
    expect(col('esp32-s3-n16r8', 'right')).toEqual(col('esp32-s3', 'right')); // N16R8 shares the DevKitC-1 layout
    // v1.1 moved the on-board WS2812 RGB LED from GPIO48 (v1.0) to GPIO38
    const s3 = MCU_CATALOG.find((b) => b.kind === 'esp32-s3')!;
    expect(s3.pins.find((p) => p.id === 'GPIO38')!.label).toContain('RGB');
    expect(s3.pins.find((p) => p.id === 'GPIO48')!.label).not.toContain('RGB');
  });

  it('AI-Thinker ESP32-CAM: two rows of 8 (not the DevKit layout)', () => {
    expect(col('esp32-cam', 'left')).toEqual(['5V', 'GND', 'GPIO12', 'GPIO13', 'GPIO15', 'GPIO14', 'GPIO2', 'GPIO4']);
    expect(col('esp32-cam', 'right')).toEqual(['3V3', 'GPIO16', 'GPIO0', 'GND2', '5V2', 'GPIO3', 'GPIO1', 'GND3']);
    expect(MCU_CATALOG.find((b) => b.kind === 'esp32-cam')!.pins).toHaveLength(16);
  });

  it('Seeed XIAO boards: D0-D6 left; 5V GND 3V3 D10 D9 D8 D7 right', () => {
    const gpios = (kind: string, side: 'left' | 'right') => col(kind, side).map((i) => (i.startsWith('GPIO') ? Number(i.slice(4)) : i));
    expect(gpios('xiao-esp32-s3', 'left')).toEqual([1, 2, 3, 4, 5, 6, 43]);
    expect(gpios('xiao-esp32-s3', 'right')).toEqual(['5V', 'GND', '3V3', 9, 8, 7, 44]);
    expect(gpios('xiao-esp32c3', 'left')).toEqual([2, 3, 4, 5, 6, 7, 21]);
    expect(gpios('xiao-esp32c3', 'right')).toEqual(['5V', 'GND', '3V3', 10, 9, 8, 20]);
    expect(gpios('xiao-esp32-c6', 'left')).toEqual([0, 1, 2, 21, 22, 23, 16]);
    expect(gpios('xiao-esp32-c6', 'right')).toEqual(['5V', 'GND', '3V3', 18, 20, 19, 17]);
    expect(gpios('xiao-rp2040', 'left')).toEqual([26, 27, 28, 29, 6, 7, 0]);
    expect(gpios('xiao-rp2040', 'right')).toEqual(['5V', 'GND', '3V3', 3, 4, 2, 1]);
  });

  it('Arduino Uno: analog + power header on one side, AREF, GND (JDIGITAL pin 15) then D13…D0 on the other (the real Uno has AREF and GND by D13); port mapping per ATmega328P datasheet', () => {
    expect(col('arduino-uno', 'right')).toEqual(['AREF', 'GND3', 'D13', 'D12', 'D11', 'D10', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2', 'D1', 'D0']);
    const uno = MCU_CATALOG.find((b) => b.kind === 'arduino-uno')!;
    const port = (id: string) => { const p = uno.pins.find((x) => x.id === id)!; return `${p.avrPort}${p.avrBit}`; };
    expect(['D0', 'D7', 'D8', 'D13', 'A0', 'A5'].map(port)).toEqual(['D0', 'D7', 'B0', 'B5', 'C0', 'C5']);
  });

  it('camera boards expose the camera pins the driver expects', () => {
    for (const kind of ['esp32-cam', 'esp32-s3-cam-n16r8']) {
      const cam = MCU_CATALOG.find((b) => b.kind === kind)!.camera!;
      const used = Object.values(cam.pins).filter((n) => n >= 0);
      expect(new Set(used).size, `${kind}: camera GPIOs are unique`).toBe(used.length);
    }
  });
});

describe('toolchain dialog', () => {
  it('lists tools from the backend and saves an override path', async () => {
    const React = await import('react');
    const { createRoot } = await import('react-dom/client');
    const { act } = await import('react-dom/test-utils');
    const { ToolchainModal } = await import('../components/ToolchainModal');
    (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
    const tools = [
      { id: 'git', label: 'Git', purpose: 'Clone', source: 'system', path: '/usr/bin/git', version: 'git version 2' },
      { id: 'openocd', label: 'OpenOCD', purpose: 'Flash ARM', source: 'missing', path: null },
    ];
    const posts: any[] = [];
    const realFetch = globalThis.fetch;
    const realLoc = Object.getOwnPropertyDescriptor(globalThis, 'location');
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (init?.method === 'POST') {
        posts.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ tools: [tools[0], { ...tools[1], source: 'override', path: '/opt/openocd' }] }), { status: 200 });
      }
      if (String(url).endsWith('/capabilities')) return new Response(JSON.stringify({ backend: true }), { status: 200 });
      return new Response(JSON.stringify({ tools }), { status: 200 });
    }) as unknown as typeof fetch;
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    try {
      await act(async () => { root.render(React.createElement(ToolchainModal, { onClose: () => {} })); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(host.textContent).toContain('/usr/bin/git');
      expect(host.textContent).toContain('not found');
      const input = host.querySelectorAll('input')[1] as HTMLInputElement;
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, '/opt/openocd');
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      const set = [...host.querySelectorAll('button')].filter((b) => b.textContent === 'Set')[1] as HTMLButtonElement;
      await act(async () => { set.click(); });
      await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
      expect(posts).toEqual([{ id: 'openocd', path: '/opt/openocd' }]);
      expect(host.textContent).toContain('your path');
    } finally {
      await act(async () => { root.unmount(); });
      globalThis.fetch = realFetch;
      if (realLoc) Object.defineProperty(globalThis, 'location', realLoc);
    }
  });
});

/**
 * ESP32-S3 boards, verified against maker documents (standing rule: source per part).
 * DevKitC-1 v1.1 J1/J3 tables: https://docs.espressif.com/projects/esp-dev-kits/en/latest/esp32s3/esp32-s3-devkitc-1/user_guide_v1.1.html
 * Freenove ESP32-S3-WROOM (FNK0085, 20 pins/side - NOT the DevKitC arrangement):
 *   https://github.com/Freenove/Freenove_ESP32_S3_WROOM_Board (ESP32S3_Pinout.png),
 *   https://www.tinkered.ai/components/esp32-s3-wroom-freenove (pin table),
 *   https://aloseed.com/it/esp32-s3-wroom-cam/ (vs DevKitC-1, SD D0=40),
 *   esp32-camera camera_pins.h CAMERA_MODEL_ESP32S3_EYE (camera DVP map).
 */
describe('ESP32-S3 board pinouts vs maker documents', () => {
  it('ESP32-S3-DevKitC-1 N16R8: full 22-pin J1/J3 order (Espressif user guide v1.1)', () => {
    expect(col('esp32-s3-n16r8', 'left')).toEqual([
      '3V3', '3V3_2', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18',
      'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V', 'GND',
    ]);
    expect(col('esp32-s3-n16r8', 'right')).toEqual([
      'GND2', 'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37',
      'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND3', 'GND4',
    ]);
  });

  it('ESP32-S3-CAM N16R8 (Freenove): 20-pin headers, own order - must NOT reuse the DevKitC map', () => {
    expect(col('esp32-s3-cam-n16r8', 'left')).toEqual([
      '3V3', 'RST', 'GPIO4', 'GPIO5', 'GPIO6', 'GPIO7', 'GPIO15', 'GPIO16', 'GPIO17', 'GPIO18',
      'GPIO8', 'GPIO3', 'GPIO46', 'GPIO9', 'GPIO10', 'GPIO11', 'GPIO12', 'GPIO13', 'GPIO14', '5V',
    ]);
    expect(col('esp32-s3-cam-n16r8', 'right')).toEqual([
      'TX', 'RX', 'GPIO1', 'GPIO2', 'GPIO42', 'GPIO41', 'GPIO40', 'GPIO39', 'GPIO38', 'GPIO37',
      'GPIO36', 'GPIO35', 'GPIO0', 'GPIO45', 'GPIO48', 'GPIO47', 'GPIO21', 'GPIO20', 'GPIO19', 'GND',
    ]);
  });

  it('ESP32-S3-CAM: on-board camera/SD/LED functions annotated on their GPIOs', () => {
    const pins = MCU_CATALOG.find((b) => b.kind === 'esp32-s3-cam-n16r8')!.pins;
    const note = (gpio: number) => pins.find((p) => p.gpioNumber === gpio)?.strappingNote ?? '';
    for (const [gpio, fn] of [
      [4, 'SIOD'], [5, 'SIOC'], [6, 'VSYNC'], [7, 'HREF'], [13, 'PCLK'], [15, 'XCLK'],
      [11, 'Y2'], [9, 'Y3'], [8, 'Y4'], [10, 'Y5'], [12, 'Y6'], [18, 'Y7'], [17, 'Y8'], [16, 'Y9'],
    ] as const) {
      expect(note(gpio), `GPIO${gpio} should note camera ${fn}`).toContain(fn);
    }
    expect(note(38)).toContain('SD');
    expect(note(39)).toContain('SD');
    expect(note(40)).toContain('SD');
    expect(note(2).toLowerCase()).toContain('led');
    expect(note(48).toLowerCase()).toContain('ws2812');
    for (const g of [35, 36, 37]) expect(note(g).toLowerCase()).toContain('psram');
  });
});

describe('module pinouts match the real breakout boards', () => {
  // INMP441: TDK InvenSense datasheet (invensense.tdk.com INMP441.pdf), section 5 "Pinout and
  // Package Dimensions" - pins SCK, WS, SD, L/R, VDD, GND. L/R selects the TDM slot:
  // L/R=GND -> data valid while WS is low (left), L/R=VDD -> WS high (right); the unused slot
  // is tri-stated within 5 BCLK cycles so two mics can share SD.
  it('INMP441 module: SCK WS SD L/R VDD GND, datasheet pin names', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'inmp441')!;
    expect(part.pins.map((p) => p.id)).toEqual(['SCK', 'WS', 'SD', 'L/R', 'VDD', 'GND']);
    expect(part.pins.find((p) => p.id === 'VDD')!.type).toBe('vcc');
    expect(part.pins.find((p) => p.id === 'GND')!.type).toBe('gnd');
  });
});

describe('MAX98357A module pinout', () => {
  // MAX98357A datasheet (analog.com MAX98357A-MAX98357B.pdf), Pin Description table: the IC's
  // BCLK, LRC (LRCLK), DIN, GAIN_SLOT, SD_MODE, VDD, GND, OUTP/OUTN map to the breakout's
  // VIN GND SD GAIN DIN BCLK LRC header and the SPK+/SPK- speaker terminal. GAIN strap table
  // (GAIN pin section): 100k->VIN 3 dB, VIN 6 dB, open 9 dB, GND 12 dB, 100k->GND 15 dB.
  it('max98357a: VIN GND SD GAIN DIN BCLK LRC + SPK+/SPK-, datasheet pin names', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'max98357a')!;
    expect(part.pins.map((p) => p.id)).toEqual(['VIN', 'GND', 'SD', 'GAIN', 'DIN', 'BCLK', 'LRC', 'SPK+', 'SPK-']);
    expect(part.pins.find((p) => p.id === 'VIN')!.type).toBe('vcc');
    expect(part.pins.find((p) => p.id === 'GND')!.type).toBe('gnd');
    expect(part.specs.Gain).toContain('15 dB');
    expect(part.specs.Gain).toContain('3 dB');
  });
});

describe('SH1106 OLED module pinout', () => {
  // 4-pin SH1106 1.3" I2C module silkscreen: GND VCC SCL SDA. Controller datasheet (pololu.com
  // SH1106.pdf): 132x64 GDDRAM, page addressing only; the module's visible 128 columns start at
  // RAM column 2; I2C slave 0x3C (0x3D when SA0 is high).
  it('oled-sh1106-i2c: GND VCC SCL SDA at 0x3C, 2-column RAM offset', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'oled-sh1106-i2c')!;
    expect(part.pins.map((p) => p.id)).toEqual(['GND', 'VCC', 'SCL', 'SDA']);
    expect(part.i2cAddress).toBe(0x3c);
    expect(part.defaultProps.columnOffset).toBe(2);
  });
});

describe('NTAG215 card and microSD SPI module', () => {
  // NXP NTAG213/215/216 datasheet (nxp.com NTAG213_215_216.pdf): NTAG215 = 540 B total,
  // 504 B user memory in pages 4-129, 7-byte UID starting 0x04 (NXP manufacturer code),
  // ISO/IEC 14443-3A / NFC Forum Type 2. The passive card has no pins - the part-level check
  // is its datasheet identity defaults.
  it('ntag215-card: datasheet identity (7-byte NXP UID, 3 cm default read range)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'ntag215-card')!;
    expect(part.pins).toEqual([]);
    expect(String(part.defaultProps.uid).startsWith('04:')).toBe(true);
    expect(String(part.defaultProps.uid).split(':')).toHaveLength(7);
    expect(part.defaultProps.readRangeCm).toBe(3);
  });

  // Generic SPI microSD module (Catalex-style, 3.3 V LDO + level shifters on board): header
  // CS SCK MOSI MISO VCC GND; card interface per the SD Physical Layer Simplified Spec.
  it('microsd-module: CS SCK MOSI MISO VCC GND', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'microsd-module')!;
    expect(part.pins.map((p) => p.id)).toEqual(['CS', 'SCK', 'MOSI', 'MISO', 'VCC', 'GND']);
  });
});

describe('RCD1027 coin vibration motor', () => {
  // RCD1027 10x2.7 mm ERM coin motor (vendor page in sources.json): 3 V rated, 1.5-3.7 V
  // operating, ~50 mA rated, ~11000 rpm. Two leads: red +, black -.
  it('vibration-motor-rcd1027: two leads, red + / blue -, datasheet ratings', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'vibration-motor-rcd1027')!;
    expect(part.pins.map((p) => p.id)).toEqual(['A', 'B']);
    expect(part.pins[0].label).toContain('red');
    expect(part.pins[1].label).toContain('blue');
    expect(part.defaultProps.ratedVoltage).toBe(3);
    expect(part.defaultProps.ratedCurrentMa).toBe(50);
  });
});

describe('DIP ICs: pin numbers 1..N counter-clockwise from the notch, as in the datasheet Pin Functions tables', () => {
  // Left column top->bottom is pin 1..N/2; right column top->bottom is pin N..N/2+1.
  const dip = (kind: string) => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === kind)!;
    const side = (s: 'left' | 'right') => part.pins.filter((p) => p.side === s).sort((a, b) => a.offset - b.offset).map((p) => p.id);
    return [...side('left'), ...side('right').reverse()]; // index i = pin i+1
  };

  it('lm358 (TI LM158/LM258/LM358 datasheet, Table 4-1 PDIP): 1 OUT1, 2 IN1-, 3 IN1+, 4 V-, 5 IN2+, 6 IN2-, 7 OUT2, 8 V+', () => {
    expect(dip('lm358')).toEqual(['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC']);
  });

  it('lm393 (TI LM393B datasheet SLCS005AH, Table 4-1 PDIP): 1 1OUT, 2 1IN-, 3 1IN+, 4 GND, 5 2IN+, 6 2IN-, 7 2OUT, 8 VCC', () => {
    expect(dip('lm393')).toEqual(['OUT1', 'IN1-', 'IN1+', 'GND', 'IN2+', 'IN2-', 'OUT2', 'VCC']);
  });

  it('bjt-2n2222 (onsemi P2N2222A, TO-92 case 29 style 17): 1 collector, 2 base, 3 emitter, drawn top to bottom', () => {
    const pins = COMPONENT_CATALOG.find((p) => p.kind === 'bjt-2n2222')!.pins.slice().sort((a, b) => a.offset - b.offset);
    expect(pins.map((p) => p.id)).toEqual(['C', 'B', 'E']);
  });

  it('bjt-2n3906 (onsemi 2N3906, TO-92 case 29 style 1): 1 emitter, 2 base, 3 collector, drawn top to bottom', () => {
    const pins = COMPONENT_CATALOG.find((p) => p.kind === 'bjt-2n3906')!.pins.slice().sort((a, b) => a.offset - b.offset);
    expect(pins.map((p) => p.id)).toEqual(['E', 'B', 'C']);
  });

  it('mosfet-irlz44n (Infineon IRLZ44N, TO-220AB): leads 1 gate, 2 drain, 3 source (tab is drain); drain drawn above source', () => {
    const pins = COMPONENT_CATALOG.find((p) => p.kind === 'mosfet-irlz44n')!.pins;
    expect(pins.map((p) => p.id).sort()).toEqual(['D', 'G', 'S']);
    expect(pins.find((p) => p.id === 'D')!.offset).toBeLessThan(pins.find((p) => p.id === 'S')!.offset);
  });

  it('catalog ratings quoted from the datasheet pages: 2N2222A card IcMax 600 mA, 2N3906 IcMax 200 mA', () => {
    expect(COMPONENT_CATALOG.find((p) => p.kind === 'bjt-2n2222')!.specs?.IcMax).toBe('600 mA');
    expect(COMPONENT_CATALOG.find((p) => p.kind === 'bjt-2n3906')!.specs?.IcMax).toBe('200 mA');
  });

  it('lm741 (TI LM741 datasheet SNOSC25D, section 5, PDIP): 1 OFFSET NULL, 2 IN-, 3 IN+, 4 V-, 5 OFFSET NULL, 6 OUT, 7 V+, 8 NC', () => {
    expect(dip('lm741')).toEqual(['NULL1', 'IN-', 'IN+', 'V-', 'NULL2', 'OUT', 'V+', 'NC']);
  });

  it('ne555 (TI NA555/NE555 datasheet, pin diagram): 1 GND, 2 TRIG, 3 OUT, 4 RESET, 5 CONT, 6 THRES, 7 DISCH, 8 VCC', () => {
    expect(dip('ne555')).toEqual(['GND', 'TRIG', 'OUT', 'RESET', 'CTRL', 'THRES', 'DISCH', 'VCC']);
  });

  it('ic-74hc595 (TI SN74HC595, Pin Functions): 1-7 QB..QH, 8 GND, 9 QH\', 10 SRCLR, 11 SRCLK, 12 RCLK, 13 OE, 14 SER, 15 QA, 16 VCC', () => {
    expect(dip('ic-74hc595')).toEqual(['QB', 'QC', 'QD', 'QE', 'QF', 'QG', 'QH', 'GND', 'QH*', 'SRCLR', 'SRCLK', 'RCLK', 'OE', 'SER', 'QA', 'VCC']);
  });
});

describe('sensor and display modules', () => {
  it('hcsr04: Vcc Trig Echo GND (Elecfreaks HC-SR04 datasheet, wiring line), 40 kHz module, 2-400 cm', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'hcsr04')!;
    expect(part.pins.map((p) => p.id)).toEqual(['VCC', 'TRIG', 'ECHO', 'GND']);
    expect(part.specs?.Range).toBe('2 cm – 400 cm');
    expect(part.specs?.Angle).toBe('15°');
  });

  it('dht22: pin 1 VDD, 2 DATA, 3 not connected, 4 GND (AM2302 wiring diagram uses pins 1, 2, 4; its pin table prints pin 3 as GND, see docs/validation/dht22.md)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'dht22')!;
    expect(part.pins.map((p) => p.label)).toEqual(['VCC', 'DATA', 'NC', 'GND']);
    expect(part.pins.map((p) => p.id)).toEqual(['VCC', 'SDA', 'NC', 'GND']);
    expect(part.specs?.Humidity).toBe('0–100% (±2%)');
  });

  it('oled-ssd1306-i2c: module header GND VCC SCL SDA at 0x3C (SSD1306 datasheet: SA0 low = 0111100)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'oled-ssd1306-i2c')!;
    expect(part.pins.map((p) => p.id)).toEqual(['GND', 'VCC', 'SCL', 'SDA']);
    expect(part.i2cAddress).toBe(0x3c);
  });
  it('servo-sg90: SIG, VCC, GND with the Orange/Red/Brown wire labels', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'servo-sg90')!;
    expect(part.pins.map((p) => p.id)).toEqual(['SIG', 'VCC', 'GND']);
    expect(part.pins.map((p) => p.label)).toEqual(['PWM (Orange)', 'VCC (Red)', 'GND (Brown)']);
  });

  it('neopixel-strip-8 pins: VCC, DIN, GND on the input side, DOUT on the output side (WS2812B pin table: 1 VDD, 2 DOUT, 3 VSS, 4 DIN)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'neopixel-strip-8')!;
    expect(part.pins.map((p) => p.id)).toEqual(['VCC', 'DIN', 'GND', 'DOUT']);
    expect(part.pins.find((p) => p.id === 'DOUT')!.side).not.toBe(part.pins.find((p) => p.id === 'DIN')!.side);
  });

  it('tft-ili9341 module header: VCC GND CS RESET DC MOSI SCK MISO (pin ids only, no bus is simulated)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'tft-ili9341')!;
    expect(part.pins.map((p) => p.id)).toEqual(['VCC', 'GND', 'CS', 'RST', 'DC', 'MOSI', 'SCK', 'MISO']);
  });

  it('lcd-1602-i2c pins: GND VCC SDA SCL, 16x2, PCF8574 address 0x27 (0100 111)', () => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === 'lcd-1602-i2c')!;
    expect(part.pins.map((p) => p.id)).toEqual(['GND', 'VCC', 'SDA', 'SCL']);
    expect(part.defaultProps).toMatchObject({ cols: 16, rows: 2, i2cAddress: 0x27 });
  });

  it.each(['bme280', 'bmp280'])('%s module header: VCC GND SCL SDA at 0x76', (kind) => {
    const part = COMPONENT_CATALOG.find((p) => p.kind === kind)!;
    expect(part.pins.map((p) => p.id)).toEqual(['VCC', 'GND', 'SCL', 'SDA']);
    expect(part.i2cAddress).toBe(0x76);
  });

  const part = (kind: string) => COMPONENT_CATALOG.find((p) => p.kind === kind)!;
  const ids = (kind: string) => part(kind).pins.map((p) => p.id);

  it('dht11: VCC, DATA (SDA), GND on the 3-pin module; the bare DHT11 has 4 pins VDD, DATA, NC, GND (Aosong sheet, pin table)', () => {
    expect(ids('dht11')).toEqual(['VCC', 'SDA', 'GND']);
  });
  it('ds18b20: TO-92 pins 1 GND, 2 DQ, 3 VDD (Dallas DS18B20 sheet, Table 1)', () => {
    expect(ids('ds18b20')).toEqual(['GND', 'DQ', 'VDD']);
  });
  it('epaper-ssd1680: VCC GND MOSI SCK CS DC; the controller also has RES# and BUSY, which the catalog part leaves out', () => {
    expect(ids('epaper-ssd1680')).toEqual(['VCC', 'GND', 'MOSI', 'SCK', 'CS', 'DC']);
    expect(ids('epaper-ssd1680')).not.toContain('BUSY');
  });
  it.each([['ic-74hc00', '00'], ['ic-74hc08', '08'], ['ic-74hc32', '32'], ['ic-74hc86', '86']])('%s (TI SN74HC%s pin table): 1 1A, 2 1B, 3 1Y, 4 2A, 5 2B, 6 2Y, 7 GND, 8 3Y, 9 3A, 10 3B, 11 4Y, 12 4A, 13 4B, 14 VCC', (k) => {
    const p = part(k);
    expect(p.pins.filter((x) => x.side === 'left').map((x) => x.id)).toEqual(['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND']);
    expect(p.pins.filter((x) => x.side === 'right').map((x) => x.id)).toEqual(['VCC', '4B', '4A', '4Y', '3B', '3A', '3Y']);
  });
  it('ic-74hc04 (TI SN74HC04 pin table): 1A 1Y 2A 2Y 3A 3Y GND 4Y 4A 5Y 5A 6Y 6A VCC', () => {
    const p = part('ic-74hc04');
    expect(p.pins.filter((x) => x.side === 'left').map((x) => x.id)).toEqual(['1A', '1Y', '2A', '2Y', '3A', '3Y', 'GND']);
    expect(p.pins.filter((x) => x.side === 'right').map((x) => x.id)).toEqual(['VCC', '6A', '6Y', '5A', '5Y', '4A', '4Y']);
  });
  it('ic-cd4017 pin order matches the onsemi MC14017B pin assignment: 1 Q5, 2 Q1, 3 Q0, 4 Q2, 5 Q6, 6 Q7, 7 Q3, 8 VSS, 9 Q8, 10 Q4, 11 Q9, 12 CO, 13 CE, 14 CLK, 15 RESET, 16 VDD', () => {
    const p = part('ic-cd4017');
    expect(p.pins.filter((x) => x.side === 'left').map((x) => x.id)).toEqual(['Q5', 'Q1', 'Q0', 'Q2', 'Q6', 'Q7', 'Q3', 'VSS']);
    expect(p.pins.filter((x) => x.side === 'right').map((x) => x.id)).toEqual(['VDD', 'RST', 'CLK', 'CLK_EN', 'CO', 'Q9', 'Q4', 'Q8']);
  });
  it("cd74hc4067 catalog pins: VCC GND S0 to S3 E, COM (id SIG, kept from the older part so saved wires land) and I0 to I15 in numeric channel order on one side: same pins as the sheet, breakout-style layout (TI SCHS209D table 4-1 pin functions)", () => {
    expect(ids('cd74hc4067')).toEqual(['VCC', 'GND', 'S0', 'S1', 'S2', 'S3', 'E', 'SIG', ...Array.from({ length: 16 }, (_, i) => `I${i}`)]);
  });
  it('ir-receiver catalog pins are OUT (id SIG), GND, VCC in the NetSonic order (UNVERIFIED against a datasheet drawing)', () => {
    expect(ids('ir-receiver')).toEqual(['SIG', 'GND', 'VCC']);
  });
  it('ic-74hc165 (TI SN74HC165, Pin Functions, 16-pin package): 1 SH/LD, 2 CLK, 3-6 E-H, 7 QH-bar, 8 GND, 9 QH, 10 SER, 11-14 A-D, 15 CLK INH, 16 VCC', () => {
    const p = part('ic-74hc165');
    expect(p.pins.filter((x) => x.side === 'left').map((x) => x.id)).toEqual(['SH/LD', 'CLK', 'E', 'F', 'G', 'H', '!QH', 'GND']);
    expect(p.pins.filter((x) => x.side === 'right').map((x) => x.id)).toEqual(['VCC', 'CLK_INH', 'D', 'C', 'B', 'A', 'SER', 'QH']);
  });
  it('lcd-1602-parallel: HD44780 4-bit interface VSS VDD RS EN D4-D7 (DB0-DB3 unused in 4-bit operation), 16x2', () => {
    expect(ids('lcd-1602-parallel')).toEqual(['VSS', 'VDD', 'RS', 'EN', 'D4', 'D5', 'D6', 'D7']);
    expect(part('lcd-1602-parallel').defaultProps).toMatchObject({ cols: 16, rows: 2 });
  });
  it('lcd-2004-i2c: GND VCC SDA SCL, 20x4, PCF8574 backpack at 0x27', () => {
    expect(ids('lcd-2004-i2c')).toEqual(['GND', 'VCC', 'SDA', 'SCL']);
    expect(part('lcd-2004-i2c').defaultProps).toMatchObject({ cols: 20, rows: 4, i2cAddress: 0x27 });
  });
  it('neopixel-ring-16 has VCC, DIN, GND and 16 pixels; neopixel-single adds DOUT on the other side and has 1 pixel (WS2812B pin table)', () => {
    expect(ids('neopixel-ring-16')).toEqual(['VCC', 'DIN', 'GND']);
    expect(part('neopixel-ring-16').defaultProps).toMatchObject({ count: 16 });
    expect(ids('neopixel-single')).toEqual(['VCC', 'DIN', 'GND', 'DOUT']);
    expect(part('neopixel-single').defaultProps).toMatchObject({ count: 1 });
    const side = (k: string, id: string) => part(k).pins.find((x) => x.id === id)!.side;
    expect(side('neopixel-single', 'DOUT')).not.toBe(side('neopixel-single', 'DIN'));
  });
  it('oled-ssd1306-spi: 4-wire SPI header GND VCC SCK(D0) MOSI(D1) RES DC CS (SSD1306 sheet, 4-wire SPI)', () => {
    expect(ids('oled-ssd1306-spi')).toEqual(['GND', 'VCC', 'SCK', 'MOSI', 'RES', 'DC', 'CS']);
  });
  it('servo-mg996r: SIG, VCC, GND (3-pin servo connector)', () => {
    expect(ids('servo-mg996r')).toEqual(['SIG', 'VCC', 'GND']);
  });
  it('ds3231-rtc: 32K SQW SCL SDA VCC GND at 0x68 (1101000, DS3231 sheet)', () => {
    expect(ids('ds3231-rtc')).toEqual(['32K', 'SQW', 'SCL', 'SDA', 'VCC', 'GND']);
    expect(part('ds3231-rtc').i2cAddress).toBe(0x68);
  });
  it('mpu6050: VCC GND SCL SDA INT at 0x68 (AD0 low; WHO_AM_I holds the upper 6 address bits 0x68)', () => {
    expect(ids('mpu6050')).toEqual(['VCC', 'GND', 'SCL', 'SDA', 'INT']);
    expect(part('mpu6050').i2cAddress).toBe(0x68);
  });
  it('pn532-nfc: GND VCC SDA SCL SS IRQ RST; I2C 7-bit address 0x24 (PN532 manual: write address 0x48, read address 0x49)', () => {
    expect(ids('pn532-nfc')).toEqual(['GND', 'VCC', 'SDA', 'SCL', 'SS', 'IRQ', 'RST']);
    expect(part('pn532-nfc').i2cAddress).toBe(0x48 >> 1);
  });
});
