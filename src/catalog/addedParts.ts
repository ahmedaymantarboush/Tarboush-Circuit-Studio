import type { ComponentDefinition, PinDef, PinType } from '../types/circuit';

const left = (id: string, label: string, offset: number, type: PinType): PinDef => ({ id, label, side: 'left', offset, type });
const right = (id: string, label: string, offset: number, type: PinType): PinDef => ({ id, label, side: 'right', offset, type });

/** Dotted (perforated) prototyping PCB: every pad is an independent, wire-able node. */
function perfboardPins(cols: number, rows: number, pitch: number, margin: number): PinDef[] {
  const pins: PinDef[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      pins.push({
        id: `R${r + 1}C${c + 1}`,
        label: `R${r + 1}C${c + 1}`,
        side: 'top',
        offset: margin + c * pitch,
        x: margin + c * pitch,
        y: margin + r * pitch,
        type: 'passive',
      });
    }
  }
  return pins;
}
const PERF_COLS = 12;
const PERF_ROWS = 7;
const PERF_PITCH = 20;
const PERF_MARGIN = 18;

export const ADDED_PARTS: ComponentDefinition[] = [
  {
    kind: 'inmp441',
    name: 'INMP441 I2S MEMS Microphone Module',
    partNumber: 'INMP441',
    category: 'Sensors',
    description:
      'Omnidirectional digital MEMS microphone, 24-bit I2S output (TDK InvenSense). Module breakout with L/R channel select. VDD 1.8–3.3 V.',
    packageStyle: 'sensor-module',
    width: 132,
    height: 126,
    bodyColor: '#1e3a8a',
    pins: [
      left('SCK', 'SCK (BCLK)', 20, 'gpio'),
      left('WS', 'WS (LRCLK)', 38, 'gpio'),
      left('SD', 'SD (DOUT)', 56, 'gpio'),
      left('L/R', 'L/R', 74, 'gpio'),
      left('VDD', 'VDD', 92, 'vcc'),
      left('GND', 'GND', 110, 'gnd'),
    ],
    datasheetUrl: 'https://invensense.tdk.com/wp-content/uploads/2015/02/INMP441.pdf',
    specs: {
      Interface: 'I2S, 24-bit, MSB-first, 64 BCLK/frame',
      Supply: '1.8 V – 3.3 V',
      Sensitivity: '-26 dBFS @ 94 dB SPL',
      SNR: '61 dBA',
      AOP: '120 dB SPL',
      Channel: 'L/R=GND → left (WS low), L/R=VDD → right (WS high)',
    },
    behavior: 'i2s-mic',
    defaultProps: { toneHz: 440, soundLevelDbSpl: 70 },
    interactiveControls: [
      { key: 'toneHz', label: 'Sound frequency', kind: 'slider', min: 20, max: 8000, step: 10, unit: 'Hz' },
      { key: 'soundLevelDbSpl', label: 'Sound level', kind: 'slider', min: 30, max: 120, step: 1, unit: 'dB SPL' },
    ],
    typicalCurrentMa: 1.4,
  },
  {
    kind: 'max98357a',
    name: 'MAX98357A I2S Class-D Amplifier',
    partNumber: 'MAX98357A',
    category: 'Semiconductors & Analog ICs',
    description:
      '3.2 W mono Class-D amplifier with I2S input (Analog Devices / Maxim). GAIN pin sets 3–15 dB; SD_MODE selects left / right / (L+R)/2 or shutdown.',
    packageStyle: 'pcb-module',
    width: 140,
    height: 168,
    bodyColor: '#7c3aed',
    pins: [
      left('VIN', 'VIN', 20, 'vcc'),
      left('GND', 'GND', 38, 'gnd'),
      left('SD', 'SD', 56, 'gpio'),
      left('GAIN', 'GAIN', 74, 'passive'),
      left('DIN', 'DIN', 92, 'gpio'),
      left('BCLK', 'BCLK', 110, 'gpio'),
      left('LRC', 'LRC', 128, 'gpio'),
      right('SPK+', 'SPK +', 60, 'passive'),
      right('SPK-', 'SPK −', 90, 'passive'),
    ],
    datasheetUrl: 'https://www.analog.com/media/en/technical-documentation/data-sheets/MAX98357A-MAX98357B.pdf',
    specs: {
      Supply: '2.5 V – 5.5 V',
      Output: '3.2 W into 4 Ω @ 5 V (10% THD)',
      Gain: 'GAIN→GND via 100k = 15 dB · GND = 12 dB · open = 9 dB · VIN = 6 dB · VIN via 100k = 3 dB',
      SD_MODE: '<0.16 V shutdown · 0.16–0.77 V (L+R)/2 · 0.77–1.4 V right · >1.4 V left',
      'Sample rates': '8 kHz – 96 kHz',
    },
    behavior: 'i2s-amp',
    defaultProps: { speakerOhms: 4 },
    interactiveControls: [{ key: 'speakerOhms', label: 'Speaker impedance', kind: 'select', options: ['4', '8'] }],
    typicalCurrentMa: 2.4,
  },
  {
    kind: 'oled-sh1106-i2c',
    name: 'SH1106 OLED 1.3" 128x64 (I2C)',
    partNumber: 'SH1106-I2C',
    category: 'Displays',
    description:
      '1.3" monochrome OLED, SH1106 controller, 4-pin I2C module (GND VCC SCL SDA) at 0x3C. 132x64 GDDRAM — the visible 128 columns start at column 2.',
    packageStyle: 'display',
    width: 168,
    height: 112,
    bodyColor: '#0f172a',
    pins: [left('GND', 'GND', 26, 'gnd'), left('VCC', 'VCC', 44, 'vcc'), left('SCL', 'SCL', 62, 'i2c_scl'), left('SDA', 'SDA', 80, 'i2c_sda')],
    datasheetUrl: 'https://www.pololu.com/file/0J1813/SH1106.pdf',
    specs: {
      Controller: 'SH1106',
      Resolution: '128x64 (132x64 RAM)',
      Interface: 'I2C 0x3C (0x3D when SA0 high)',
      Supply: '3.3 V – 5 V',
      Addressing: 'Page addressing only (no horizontal mode)',
    },
    behavior: 'oled-ssd1306',
    defaultProps: { i2cAddress: 0x3c, controller: 'SH1106', columnOffset: 2 },
    i2cAddress: 0x3c,
    typicalCurrentMa: 15,
  },
  {
    kind: 'ntag215-card',
    name: 'NTAG215 NFC Card / Tag',
    partNumber: 'NTAG215',
    category: 'Wireless, RFID & Comms',
    description:
      'Passive ISO14443A NFC tag (NXP NTAG215): 7-byte UID, 504 bytes user memory (135 pages × 4 B). Place within ~3 cm of a PN532 / MFRC522 antenna to be read.',
    packageStyle: 'nfc-card',
    width: 96,
    height: 60,
    bodyColor: '#f8fafc',
    pins: [],
    datasheetUrl: 'https://www.nxp.com/docs/en/data-sheet/NTAG213_215_216.pdf',
    specs: { Frequency: '13.56 MHz', Memory: '540 B total / 504 B user', UID: '7 bytes (starts 0x04)', Protocol: 'ISO/IEC 14443-3A, NFC Forum Type 2' },
    behavior: 'nfc-tag',
    defaultProps: { uid: '04:5B:2C:6A:91:4E:80', ndefText: 'Hello from NTAG215', readRangeCm: 3 },
    interactiveControls: [
      { key: 'uid', label: 'UID (7 bytes)', kind: 'text' },
      { key: 'ndefText', label: 'NDEF text record', kind: 'text' },
    ],
  },
  {
    kind: 'vibration-motor-rcd1027',
    name: 'Coin Vibration Motor RCD1027 (10 × 2.7 mm)',
    partNumber: 'RCD1027',
    category: 'Motors & Actuators',
    description:
      'Flat 10 mm ERM coin vibration motor. 3 V rated (1.5–3.7 V), ~50 mA, ~11 000 rpm. Red lead = +, blue lead = − (vendor listing). Drive through a transistor, never straight from a GPIO.',
    packageStyle: 'coin-motor',
    width: 76,
    height: 52,
    bodyColor: '#94a3b8',
    pins: [left('A', '+ (red)', 16, 'passive'), left('B', '− (blue)', 36, 'passive')],
    datasheetUrl: 'https://makerselectronics.com/product/mini-coin-vibration-motor-rcd1027-1-53-7v/',
    specs: { 'Rated voltage': '3 V', 'Operating range': '1.5 V – 3.7 V', 'Rated current': '50 mA', Speed: '11 000 ± 2 500 rpm', Size: '10 mm Ø × 2.7 mm' },
    behavior: 'vibration-motor',
    defaultProps: { ratedVoltage: 3, ratedCurrentMa: 50 },
    typicalCurrentMa: 50,
  },
  {
    kind: 'pushbutton-reset',
    name: 'Push Button (Reset)',
    partNumber: 'SW-RESET-PTS125',
    category: 'Switches & Inputs',
    description:
      'Momentary tactile reset button (red cap). Wire one leg to the MCU RST/EN pin and the other to GND; pressing it resets that board.',
    packageStyle: 'switch',
    width: 72,
    height: 48,
    bodyColor: '#dc2626',
    pins: [left('A', 'RST', 24, 'passive'), right('B', 'GND', 24, 'passive')],
    datasheetUrl: 'https://www.farnell.com/datasheets/3743015.pdf',
    specs: { Type: 'SPST-NO momentary', Rating: '50 mA @ 12 VDC', Travel: '0.20 to 0.35 mm by force option', Role: 'MCU reset' },
    behavior: 'pushbutton',
    defaultProps: { pressed: false, activeLow: false },
  },
  {
    kind: 'perfboard-12x7',
    name: 'Dotted PCB Board (12 × 7)',
    partNumber: 'PERFBOARD-2.54',
    category: 'Prototyping & Instruments',
    description:
      'Perforated prototyping board, 2.54 mm pitch. Each pad is an independent solder point — draw wires between pads (and to parts) to build permanent circuits.',
    packageStyle: 'perfboard',
    width: PERF_MARGIN * 2 + (PERF_COLS - 1) * PERF_PITCH,
    height: PERF_MARGIN * 2 + (PERF_ROWS - 1) * PERF_PITCH,
    bodyColor: '#c2a35a',
    pins: perfboardPins(PERF_COLS, PERF_ROWS, PERF_PITCH, PERF_MARGIN),
    datasheetUrl: 'https://en.wikipedia.org/wiki/Perfboard',
    specs: { Pitch: '2.54 mm', Pads: `${PERF_COLS * PERF_ROWS}`, Material: 'FR-4, tinned pads' },
    behavior: 'perfboard',
    defaultProps: {},
  },
];
